import { Logger } from '@nestjs/common';
import type { AlchemyService } from '../alchemy/alchemy.service';
import { USDC_MINT } from '../config/constants';
import type { TokensService } from '../tokens/tokens.service';
import type { BriefLot, Valuation } from './brief-math';
import { providerQuote } from './quotes';

export class SnapshotBudgetExhausted extends Error {}
const logger = new Logger('BriefValuation');
const HOUR = 3_600_000;
type Prices = Pick<TokensService, 'getMarketSnapshots' | 'getOHLCV'>;
// History reads have a separate allowance so they cannot consume alert slots.
type Reserve = (
  scope: 'tokens-snapshots' | 'tokens-brief-history',
) => Promise<boolean>;

export async function valueBriefWallet(
  wallet: string,
  observedAt: Date,
  alchemy: Pick<AlchemyService, 'getTokenAccounts'>,
  tokens: Prices & Pick<TokensService, 'resolveMint'>,
  reserve: Reserve,
): Promise<Valuation> {
  const accounts = await alchemy.getTokenAccounts(wallet, {
    strict: true,
    includeEmpty: true,
  });
  const byMint = new Map<string, { units: bigint; amount: number }>();
  for (const account of accounts) {
    if (
      !account.address ||
      account.owner !== wallet ||
      !Number.isSafeInteger(account.amount) ||
      account.amount < 0 ||
      !Number.isFinite(account.uiAmount) ||
      account.uiAmount < 0
    )
      throw new Error('Incomplete wallet inventory');
    if (!account.amount) continue;
    const balance = byMint.get(account.mint) ?? { units: 0n, amount: 0 };
    balance.units += BigInt(account.amount);
    balance.amount += account.uiAmount;
    byMint.set(account.mint, balance);
  }

  const lots = Object.create(null) as Record<string, BriefLot>;
  const cash = byMint.get(USDC_MINT);
  if (cash)
    lots[USDC_MINT] = {
      assetId: 'usdc',
      ticker: 'USDC',
      units: cash.units.toString(),
      amount: cash.amount,
      price: 1,
    };
  const mints = [...byMint.keys()].filter((mint) => mint !== USDC_MINT);
  // Bound wallet work. Incomplete inventory will not show a portfolio value.
  if (mints.length > 100) return { reliable: false, accounts: [], lots: {} };
  const valuationDeadline = Date.now() + 60_000;
  for (const mint of mints) {
    if (Date.now() > valuationDeadline)
      throw new Error('Wallet valuation timed out');
    const equity = await tokens.resolveMint(mint);
    if (!equity) continue;
    const balance = byMint.get(mint);
    if (!balance) throw new Error('Missing wallet balance');
    lots[mint] = {
      assetId: equity.id,
      ticker: equity.ticker,
      units: balance.units.toString(),
      amount: balance.amount,
    };
  }

  const priced = await priceBriefLots(
    lots,
    observedAt,
    tokens,
    reserve,
    valuationDeadline,
  );
  return { ...priced, accounts: accounts.map(({ address }) => address) };
}

// Only the last fully elapsed UTC hour for this token qualifies. A stock
// chart or a different issuer's token can have a different unit price.
async function hourlyClose(
  tokens: Pick<Prices, 'getOHLCV'>,
  mint: string,
  assetId: string,
  observedAt: Date,
) {
  const end = Math.floor(observedAt.getTime() / HOUR) * HOUR;
  const start = end - HOUR;
  try {
    const bars = await tokens.getOHLCV(assetId, {
      mint,
      timeframe: '1H',
      start: new Date(start),
      end: new Date(end - 1),
    });
    const matches = bars.filter((bar) => bar.timestamp.getTime() === start);
    const bar = matches[0];
    if (
      matches.length === 1 &&
      bar &&
      Number.isFinite(bar.close) &&
      bar.close > 0 &&
      bar.low > 0 &&
      bar.low <= bar.close &&
      bar.close <= bar.high &&
      Number.isFinite(bar.high) &&
      bar.volume !== undefined &&
      Number.isFinite(bar.volume) &&
      bar.volume > 0
    )
      return bar.close;
  } catch (error) {
    logger.warn({
      message: 'Brief hourly close unavailable',
      assetId,
      error: error instanceof Error ? error.name : 'Error',
    });
  }
  return undefined;
}

export async function priceBriefLots(
  lots: Valuation['lots'],
  observedAt: Date,
  tokens: Prices,
  reserve: Reserve,
  deadline: number,
) {
  const equities = Object.keys(lots).filter((mint) => mint !== USDC_MINT);
  let reliable = true;
  let usedHourlyClose = false;
  if (equities.length) {
    if (!(await reserve('tokens-snapshots')))
      throw new SnapshotBudgetExhausted();
    const snapshots = await tokens.getMarketSnapshots(equities);
    const byMint = new Map(snapshots.map((q) => [q.mint, q]));
    for (const mint of equities) {
      lots[mint].verifiedPrice = false;
      const quote = byMint.get(mint);
      const live = quote && providerQuote(quote, new Date(), 30 * 60_000);
      if (live) {
        lots[mint].verifiedPrice = true;
        lots[mint].price = live.price;
        continue;
      }
      const close =
        Date.now() < deadline && (await reserve('tokens-brief-history'))
          ? await hourlyClose(tokens, mint, lots[mint].assetId, observedAt)
          : undefined;
      if (close !== undefined) {
        lots[mint].verifiedPrice = true;
        lots[mint].price = close;
        usedHourlyClose = true;
        continue;
      }
      reliable = false;
      // Preserve the indicative wallet estimate without using it for performance.
      if (
        quote &&
        quote.priceUpdatedAt === undefined &&
        quote.providerFetchedAt === undefined &&
        quote.lastTradeAt === undefined &&
        typeof quote.price === 'number' &&
        Number.isFinite(quote.price) &&
        quote.price > 0
      )
        lots[mint].price = quote.price;
    }
  }
  return total(lots, usedHourlyClose, reliable);
}

// Revisit delayed candles without moving the balance observation or applying
// today's live prices to yesterday. Legacy estimates lack per-lot provenance.
export async function recoverBriefPrices(
  saved: Valuation,
  observedAt: Date,
  tokens: Pick<Prices, 'getOHLCV'>,
  reserve: Reserve,
): Promise<Valuation> {
  if (saved.reliable) return saved;
  const missing = Object.entries(saved.lots).filter(
    ([mint, lot]) => mint !== USDC_MINT && !lot.verifiedPrice,
  );
  if (!missing.length) return saved;
  const lots = { ...saved.lots };
  const deadline = Date.now() + 30_000;
  for (const [mint, lot] of missing) {
    if (Date.now() >= deadline || !(await reserve('tokens-brief-history')))
      return saved;
    const price = await hourlyClose(tokens, mint, lot.assetId, observedAt);
    if (price === undefined) return saved;
    lots[mint] = { ...lot, price, verifiedPrice: true };
  }
  return { ...saved, ...total(lots, true, true) };
}

function total(
  lots: Valuation['lots'],
  usedHourlyClose: boolean,
  reliable: boolean,
) {
  const positions = Object.values(lots);
  const value = positions.reduce(
    (sum, lot) => sum + lot.amount * (lot.price ?? NaN),
    0,
  );
  return {
    lots,
    usedHourlyClose,
    value: Number.isFinite(value) ? value : undefined,
    reliable: reliable && Number.isFinite(value),
  };
}

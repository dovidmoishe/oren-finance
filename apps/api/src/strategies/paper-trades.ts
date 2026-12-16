import type { AssetRef, Decision, PaperRunBook } from '../../types/strategies';
import { PAPER_MODEL, type PaperQuoteTerms } from '../../types/paper';
import { rawToUiNumber } from '../common/amount';
import { netOutput } from '../paper/strategy';
import { explainFill, explainSkip, usd } from './explain';
import { checkBuy, type RunLimits } from './limits';
import type { StrategyEventType } from './run-writes';
import type { StrategyMarket } from './strategy-market';

/**
 * The paper book's trades and marks, priced with real quotes: what the
 * positions are worth, the move toward a decision's targets inside the run's
 * limits, and the sale of everything at a limit stop. Each function changes
 * the book it is given and appends what happened to `events`; the runner
 * saves both in one write, or neither when a quote fails part-way.
 */

/** One entry for the run's event log, saved with the step's book. */
export type StepEvent = {
  type: StrategyEventType;
  payload: Record<string, unknown>;
  explanation: string;
};

const YEAR = 365 * 24 * 3_600_000;
const FEE = BigInt(PAPER_MODEL.fixedCostUsdcRaw);
/** Skip moves smaller than this share of the money, as the backtest does. */
const BAND = 0.02;
const MIN_ORDER_RAW = 1_000_000n;
const USDC_DECIMALS = 6;

export const toUsd = (raw: bigint) => rawToUiNumber(raw, USDC_DECIMALS);

/** Shares a raw token amount stands for. */
export const shares = (ref: AssetRef | undefined, raw: bigint) =>
  rawToUiNumber(raw, ref?.decimals ?? 8) * (ref?.uiMultiplier ?? 1);

/** What each position would fetch if sold now, in micro-USDC, after fees. */
async function positionValues(market: StrategyMarket, book: PaperRunBook) {
  const out: Record<string, bigint> = {};
  for (const [asset, p] of Object.entries(book.positions)) {
    const qty = BigInt(p.quantityRaw);
    if (qty <= 0n) continue;
    const q = await market.quote(p.mint, 'sell', qty);
    const net = netOutput(q) - FEE;
    out[asset] = net > 0n ? net : 0n;
  }
  return out;
}

/** What the book is worth now, in USD: cash plus what every position would fetch. */
export async function bookEquity(market: StrategyMarket, book: PaperRunBook) {
  const values = await positionValues(market, book);
  return toUsd(
    BigInt(book.cashUsdcRaw) +
      Object.values(values).reduce((s, v) => s + v, 0n),
  );
}

/** Each position's share of the book, for the daily summary. */
export async function bookWeights(market: StrategyMarket, book: PaperRunBook) {
  const values = await positionValues(market, book);
  const total =
    BigInt(book.cashUsdcRaw) +
    Object.values(values).reduce((s, v) => s + v, 0n);
  return Object.fromEntries(
    Object.entries(values).map(([a, v]) => [
      a,
      total > 0n ? Number(v) / Number(total) : 0,
    ]),
  );
}

/** Moves the book toward the decision's targets: sells first so their cash funds the buys. */
export async function rebalance(
  market: StrategyMarket,
  book: PaperRunBook,
  refs: Record<string, AssetRef>,
  limits: RunLimits,
  decision: Decision,
  now: Date,
  events: StepEvent[],
) {
  const values = await positionValues(market, book);
  let cash = BigInt(book.cashUsdcRaw);
  const equityRaw = cash + Object.values(values).reduce((s, v) => s + v, 0n);
  const equity = Number(equityRaw);
  const band = equity * BAND;

  for (const [asset, held] of Object.entries(values)) {
    const target = equity * (decision.targets[asset] ?? 0);
    const excess = Number(held) - target;
    if (excess <= band && target > 0) continue;
    if (excess <= 0) continue;
    const position = book.positions[asset];
    const qty = BigInt(position.quantityRaw);
    const sell =
      target <= 0
        ? qty
        : (qty * BigInt(Math.floor(excess))) / (held > 0n ? held : 1n);
    if (sell <= 0n) continue;
    const q = await market.quote(position.mint, 'sell', sell);
    const proceeds = netOutput(q) - FEE;
    if (proceeds <= 0n) continue;
    cash += proceeds;
    const left = qty - sell;
    if (left > 0n) position.quantityRaw = String(left);
    else delete book.positions[asset];
    book.dayFills = (book.dayFills ?? 0) + 1;
    events.push({
      type: 'fill',
      payload: {
        side: 'sell',
        asset,
        mint: position.mint,
        quantityRaw: String(sell),
        usdcRaw: String(proceeds),
        quote: q,
      },
      explanation: explainFill(
        {
          side: 'sell',
          asset,
          usd: toUsd(proceeds),
          shares: shares(refs[asset], sell),
          cause: 'target',
        },
        decision,
      ),
    });
  }
  book.cashUsdcRaw = String(cash);

  const costsLastYear = book.costs
    .filter((c) => +now - Date.parse(c.at) < YEAR)
    .reduce((s, c) => s + c.usd, 0);
  let spent = costsLastYear;
  for (const asset of Object.keys(decision.targets)) {
    const weight = decision.targets[asset] ?? 0;
    if (weight <= 0 || !refs[asset]) continue;
    const held = Number(values[asset] ?? 0n);
    const stillHeld = book.positions[asset] ? held : 0;
    const gap = equity * weight - stillHeld;
    if (gap <= band) continue;
    let budget = gap;
    let cappedBy: string | undefined;
    const positionCap = (equity * limits.maxPositionPct) / 100 - stillHeld;
    if (budget > positionCap) {
      budget = positionCap;
      cappedBy = `your ${limits.maxPositionPct}% position limit`;
    }
    if (budget > limits.maxOrderUsd * 1e6) {
      budget = limits.maxOrderUsd * 1e6;
      cappedBy = `your ${usd(limits.maxOrderUsd)} order limit`;
    }
    const available = Number(cash - FEE);
    if (budget > available) budget = available;
    const amount = BigInt(Math.floor(budget));
    if (amount < MIN_ORDER_RAW) continue;
    const mint = refs[asset].mint;
    let bought: bigint;
    let back: bigint;
    let roundTripBps: number | null = null;
    let q: PaperQuoteTerms;
    try {
      q = await market.quote(mint, 'buy', amount);
      bought = netOutput(q);
      const exit = await market.quote(mint, 'sell', bought);
      back = netOutput(exit) - FEE;
      roundTripBps = Math.round(
        (10_000 * Number(amount + FEE - back)) / Number(amount),
      );
    } catch (e) {
      book.daySkips = (book.daySkips ?? 0) + 1;
      events.push({
        type: 'skip',
        payload: {
          side: 'buy',
          asset,
          usdcRaw: String(amount),
          error: e instanceof Error ? e.message : String(e),
        },
        explanation: explainSkip({
          side: 'buy',
          asset,
          usd: toUsd(amount),
          reason: 'no route could be quoted',
        }),
      });
      continue;
    }
    const costUsd = toUsd(amount + FEE - back);
    const verdict = checkBuy(limits, {
      asset,
      usd: toUsd(amount),
      weightAfterPct: (100 * (stillHeld + Number(back))) / equity,
      roundTripBps,
      costUsd,
      costsLastYearUsd: spent,
      equityUsd: equity / 1e6,
    });
    if (!verdict.ok) {
      book.daySkips = (book.daySkips ?? 0) + 1;
      events.push({
        type: 'skip',
        payload: {
          side: 'buy',
          asset,
          usdcRaw: String(amount),
          rule: verdict.rule,
          roundTripBps,
        },
        explanation: explainSkip({
          side: 'buy',
          asset,
          usd: toUsd(amount),
          reason: verdict.reason,
        }),
      });
      continue;
    }
    cash -= amount + FEE;
    const position = book.positions[asset] ?? { mint, quantityRaw: '0' };
    position.quantityRaw = String(BigInt(position.quantityRaw) + bought);
    book.positions[asset] = position;
    book.costs.push({ at: now.toISOString(), usd: costUsd });
    spent += costUsd;
    book.dayFills = (book.dayFills ?? 0) + 1;
    events.push({
      type: 'fill',
      payload: {
        side: 'buy',
        asset,
        mint,
        usdcRaw: String(amount),
        quantityRaw: String(bought),
        roundTripBps,
        costUsd,
        quote: q,
      },
      explanation: explainFill(
        {
          side: 'buy',
          asset,
          usd: toUsd(amount),
          shares: shares(refs[asset], bought),
          roundTripBps,
          cause: 'target',
          cappedBy,
        },
        decision,
      ),
    });
  }
  book.cashUsdcRaw = String(cash);
  book.costs = book.costs.filter((c) => +now - Date.parse(c.at) < YEAR);
}

/** Sells every position to stop at a limit. Returns what was sold, for the explanation. */
export async function sellAll(
  market: StrategyMarket,
  book: PaperRunBook,
  refs: Record<string, AssetRef>,
  now: Date,
  events: StepEvent[],
) {
  let cash = BigInt(book.cashUsdcRaw);
  const sold: string[] = [];
  for (const [asset, p] of Object.entries(book.positions)) {
    const qty = BigInt(p.quantityRaw);
    const q = await market.quote(p.mint, 'sell', qty);
    const proceeds = netOutput(q) - FEE;
    cash += proceeds > 0n ? proceeds : 0n;
    delete book.positions[asset];
    sold.push(`${asset} for ${usd(toUsd(proceeds))}`);
    book.dayFills = (book.dayFills ?? 0) + 1;
    events.push({
      type: 'fill',
      payload: {
        side: 'sell',
        asset,
        mint: p.mint,
        quantityRaw: p.quantityRaw,
        usdcRaw: String(proceeds),
        cause: 'limit',
        at: now.toISOString(),
      },
      explanation: explainFill(
        {
          side: 'sell',
          asset,
          usd: toUsd(proceeds),
          shares: shares(refs[asset], qty),
          cause: 'limit',
        },
        null,
      ),
    });
  }
  book.cashUsdcRaw = String(cash);
  return sold;
}

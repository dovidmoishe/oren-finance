import type { WrappedSide } from '../../types/wrapped';
import type {
  AlchemyParsedTokenBalance,
  AlchemyParsedTransaction,
} from '../alchemy/alchemy.types';
import { USDC_MINT } from '../config/constants';

/** Wrapped SOL: counted together with the wallet's native SOL. */
export const WSOL_MINT = 'So11111111111111111111111111111111111111112';

/**
 * A SOL move smaller than this (fee excluded) is account rent or a tip, not the other side
 * of a trade. Opening a Token-2022 account costs about 0.002 to 0.003 SOL; closing one
 * refunds it.
 */
export const SOL_TRADE_MIN_LAMPORTS = 5_000_000n;

export interface TokenDelta {
  /** Raw base units, exact. */
  raw: bigint;
  decimals: number;
}

/** How one transaction changed what the wallet holds. */
export interface WalletDeltas {
  /** Token balance change per mint, zero changes and wrapped SOL left out. */
  tokens: Map<string, TokenDelta>;
  /**
   * Native SOL plus wrapped SOL change: the swap alone, with the network fee, token
   * account rent and validator tips added back.
   */
  solLamports: bigint;
}

/** One stock bought or sold in one transaction. */
export interface ClassifiedTrade {
  signature: string;
  /** Block time, ms since epoch. */
  at: number;
  /**
   * Where the transaction sits in the wallet's history, oldest first. Block times are
   * whole seconds, so two trades in the same second are ordered by this, not by their
   * signatures, which aren't chronological. Absent only in hand-built tests.
   */
  order?: number;
  mint: string;
  side: WrappedSide;
  /** Stablecoins paid or received for this asset alone; null when that isn't knowable. */
  usd: number | null;
  /** Stablecoin side of the whole transaction, shared by every asset in it. */
  txUsd: number | null;
  /** How much of the asset moved, in whole units (always positive). */
  quantity: number;
  /**
   * SOL paid or received for this asset alone, when SOL was the other side and nothing
   * else moved the same way; null otherwise. Used to price trades that had no stablecoin.
   */
  sol: number | null;
}

/** Oldest first: by block time, then by place in the wallet's history, then stably. */
export function chronological(
  a: Pick<ClassifiedTrade, 'at' | 'order' | 'signature' | 'mint'>,
  b: Pick<ClassifiedTrade, 'at' | 'order' | 'signature' | 'mint'>,
): number {
  return (
    a.at - b.at ||
    (a.order ?? 0) - (b.order ?? 0) ||
    a.signature.localeCompare(b.signature) ||
    a.mint.localeCompare(b.mint)
  );
}

const LAMPORTS_PER_SOL = 1_000_000_000;

function solAmount(lamports: bigint): number {
  const abs = lamports < 0n ? -lamports : lamports;
  return Number(abs) / LAMPORTS_PER_SOL;
}

function rawAmount(balance: AlchemyParsedTokenBalance): bigint {
  const amount = balance.uiTokenAmount?.amount;
  if (!amount || !/^\d+$/.test(amount)) return 0n;
  return BigInt(amount);
}

function accountKey(
  key: { pubkey?: string } | string | undefined,
): string | undefined {
  return typeof key === 'string' ? key : key?.pubkey;
}

/**
 * The network fee (base plus priority, in lamports) this wallet paid on a transaction:
 * the first account pays it, failed or not. Null when someone else paid.
 */
export function feePaid(
  tx: AlchemyParsedTransaction,
  wallet: string,
): bigint | null {
  const payer = accountKey(tx.transaction?.message?.accountKeys?.[0]);
  if (payer !== wallet) return null;
  const fee = tx.meta?.fee;
  return typeof fee === 'number' && fee >= 0 ? BigInt(fee) : 0n;
}

/**
 * Jito's published tip accounts. A SOL transfer to one of these pays for block placement,
 * not for the asset, so it is left out of the trade's SOL side.
 */
export const TIP_ACCOUNTS: ReadonlySet<string> = new Set([
  '96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5',
  'HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe',
  'Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY',
  'ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1zt6iGPaS49',
  'DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh',
  'ADuUkR4vqLUMWXxW9gh6D6L8pMSawimctcNZ5pGwDcEt',
  'DttWaMuVvTiduZRnguLF7jNxTgiMBZ1hyAumKUiL2KRL',
  '3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT',
]);

/**
 * Rent the wallet's token accounts took or gave back in this transaction: an account the
 * swap opened (no lamports before) holds rent the wallet paid, and one it closed (none
 * after) refunded its rent to the wallet. Wrapped SOL sitting in such an account is
 * already counted as SOL, so only the rent part is returned. Positive means rent paid.
 */
function tokenAccountRent(
  tx: AlchemyParsedTransaction,
  wallet: string,
): bigint {
  const wrappedIn = (
    balances: AlchemyParsedTokenBalance[] | undefined,
    index: number,
  ) => {
    const found = balances?.find(
      (balance) => balance.accountIndex === index && balance.mint === WSOL_MINT,
    );
    return found ? rawAmount(found) : 0n;
  };
  const indexes = new Set<number>();
  for (const balance of [
    ...(tx.meta?.preTokenBalances ?? []),
    ...(tx.meta?.postTokenBalances ?? []),
  ])
    if (balance.owner === wallet && typeof balance.accountIndex === 'number')
      indexes.add(balance.accountIndex);

  let rent = 0n;
  for (const index of indexes) {
    const pre = tx.meta?.preBalances?.[index];
    const post = tx.meta?.postBalances?.[index];
    if (typeof pre !== 'number' || typeof post !== 'number') continue;
    if (pre === 0 && post > 0) {
      const paid = BigInt(post) - wrappedIn(tx.meta?.postTokenBalances, index);
      if (paid > 0n) rent += paid;
    } else if (pre > 0 && post === 0) {
      const refunded =
        BigInt(pre) - wrappedIn(tx.meta?.preTokenBalances, index);
      if (refunded > 0n) rent -= refunded;
    }
  }
  return rent;
}

/** Lamports the wallet sent to a known tip account, top-level or inner instructions. */
function tipsPaid(tx: AlchemyParsedTransaction, wallet: string): bigint {
  const instructions = [
    ...(tx.transaction?.message?.instructions ?? []),
    ...(tx.meta?.innerInstructions ?? []).flatMap(
      (inner) => inner.instructions ?? [],
    ),
  ];
  let tips = 0n;
  for (const instruction of instructions) {
    if (instruction.program !== 'system') continue;
    if (instruction.parsed?.type !== 'transfer') continue;
    const info = instruction.parsed.info ?? {};
    if (info.source !== wallet) continue;
    if (typeof info.destination !== 'string') continue;
    if (!TIP_ACCOUNTS.has(info.destination)) continue;
    const lamports = info.lamports;
    if (typeof lamports === 'number' && Number.isSafeInteger(lamports))
      tips += BigInt(lamports);
  }
  return tips;
}

/**
 * The wallet's balance change per mint: the sum of its token accounts after, minus before.
 * Accounts owned by pools, routers or anyone else are ignored, so intermediate hops of a
 * swap route never count.
 */
export function walletDeltas(
  tx: AlchemyParsedTransaction,
  wallet: string,
): WalletDeltas {
  const totals = new Map<string, TokenDelta>();
  const add = (
    balances: AlchemyParsedTokenBalance[] | undefined,
    sign: 1n | -1n,
  ) => {
    for (const balance of balances ?? []) {
      if (balance.owner !== wallet || !balance.mint) continue;
      const current = totals.get(balance.mint) ?? {
        raw: 0n,
        decimals: balance.uiTokenAmount?.decimals ?? 0,
      };
      current.raw += sign * rawAmount(balance);
      totals.set(balance.mint, current);
    }
  };
  add(tx.meta?.postTokenBalances, 1n);
  add(tx.meta?.preTokenBalances, -1n);

  let solLamports = 0n;
  const keys = tx.transaction?.message?.accountKeys ?? [];
  const index = keys.findIndex((key) => accountKey(key) === wallet);
  const pre = tx.meta?.preBalances?.[index];
  const post = tx.meta?.postBalances?.[index];
  if (index >= 0 && typeof pre === 'number' && typeof post === 'number') {
    solLamports = BigInt(post) - BigInt(pre);
    // The first account pays the fee; a fee is not a trade.
    if (index === 0) solLamports += BigInt(tx.meta?.fee ?? 0);
    // Rent and tips are paid from the wallet but buy nothing; neither is a trade.
    solLamports += tokenAccountRent(tx, wallet) + tipsPaid(tx, wallet);
  }
  const wrapped = totals.get(WSOL_MINT);
  if (wrapped) solLamports += wrapped.raw;
  totals.delete(WSOL_MINT);

  for (const [mint, delta] of totals) if (delta.raw === 0n) totals.delete(mint);
  return { tokens: totals, solLamports };
}

/** True when the wallet both gave and got something, the shape of any swap. */
export function hasTwoSides(deltas: WalletDeltas): boolean {
  let up = false;
  let down = false;
  for (const { raw } of deltas.tokens.values()) {
    if (raw > 0n) up = true;
    else down = true;
  }
  if (deltas.solLamports >= SOL_TRADE_MIN_LAMPORTS) up = true;
  if (deltas.solLamports <= -SOL_TRADE_MIN_LAMPORTS) down = true;
  return up && down;
}

/**
 * USD stablecoins on Solana. They price a trade; they are never the thing traded, so a
 * stable-to-stable swap is not a trade at all. Each counts at face value.
 */
export const STABLE_MINTS: ReadonlySet<string> = new Set([
  USDC_MINT,
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
  '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', // PYUSD
  'USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA', // USDS
  '2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH', // USDG
]);

/** Mints worth asking the token registry about: any token in a two-sided transaction. */
export function candidateMints(deltas: WalletDeltas): string[] {
  if (!hasTwoSides(deltas)) return [];
  return [...deltas.tokens.keys()].filter((mint) => !STABLE_MINTS.has(mint));
}

function uiAmount({ raw, decimals }: TokenDelta): number {
  const negative = raw < 0n;
  const abs = negative ? -raw : raw;
  const scale = 10n ** BigInt(decimals);
  const value = Number(abs / scale) + Number(abs % scale) / Number(scale);
  return negative ? -value : value;
}

function roundCents(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Stock trades in one transaction. A stock counts as traded when its balance changed and
 * the wallet paid or received something else in the same transaction: USDC or another
 * token moving the other way, or SOL beyond rent and fees. A transfer with nothing on the
 * other side is not a trade. A stock-to-stock swap is a sell of one and a buy of the other.
 */
export function classifyTrades(
  signature: string,
  at: number,
  deltas: WalletDeltas,
  isStock: (mint: string) => boolean,
): ClassifiedTrade[] {
  const stocks = [...deltas.tokens].filter(([mint]) => isStock(mint));
  if (!stocks.length) return [];
  const stables = [...deltas.tokens].filter(([mint]) => STABLE_MINTS.has(mint));
  const trades: ClassifiedTrade[] = [];

  for (const [mint, delta] of stocks) {
    const sign = delta.raw > 0n ? 1n : -1n;
    const opposite = (raw: bigint) => raw * sign < 0n;
    const otherToken = [...deltas.tokens].some(
      ([other, { raw }]) => other !== mint && opposite(raw),
    );
    const sol =
      opposite(deltas.solLamports) &&
      deltas.solLamports * -sign >= SOL_TRADE_MIN_LAMPORTS;
    if (!otherToken && !sol) continue;

    // Any dollar stablecoin counts as the dollar side, not only USDC.
    const stableUsd = stables
      .filter(([, other]) => opposite(other.raw))
      .reduce((sum, [, other]) => sum + Math.abs(uiAmount(other)), 0);
    const txUsd = stableUsd > 0 ? roundCents(stableUsd) : null;
    // The dollars belong to this stock alone only when nothing else moved the same way.
    const sameSide = stocks.filter(([, other]) => other.raw * sign > 0n).length;
    const alone =
      sameSide === 1 &&
      ![...deltas.tokens].some(
        ([other, { raw }]) => other !== mint && raw * sign > 0n,
      );
    trades.push({
      signature,
      at,
      mint,
      side: sign > 0n ? 'buy' : 'sell',
      usd: txUsd !== null && alone ? txUsd : null,
      txUsd,
      quantity: Math.abs(uiAmount(delta)),
      sol:
        sol && alone && txUsd === null ? solAmount(deltas.solLamports) : null,
    });
  }
  return trades;
}

/**
 * Crypto trades in one transaction: every token that is neither a tokenized stock nor a
 * stablecoin, bought or sold against something moving the other way (a stablecoin, SOL,
 * a stock or another token). SOL itself is the asset traded only against stablecoins:
 * SOL for USDC is a SOL sell, but SOL for BONK is only a BONK buy. Token to token is a
 * sell of one and a buy of the other. SOL trades use the wrapped SOL mint.
 */
export function classifyCryptoTrades(
  signature: string,
  at: number,
  deltas: WalletDeltas,
  isStock: (mint: string) => boolean,
): ClassifiedTrade[] {
  const solRaw =
    deltas.solLamports >= SOL_TRADE_MIN_LAMPORTS ||
    deltas.solLamports <= -SOL_TRADE_MIN_LAMPORTS
      ? deltas.solLamports
      : 0n;
  const tokens = [...deltas.tokens].filter(
    ([mint]) => !STABLE_MINTS.has(mint) && !isStock(mint),
  );
  const stables = [...deltas.tokens].filter(([mint]) => STABLE_MINTS.has(mint));
  // Anything other than stables and SOL: stocks and tokens.
  const nonQuote = [...deltas.tokens].filter(
    ([mint]) => !STABLE_MINTS.has(mint),
  );

  const assets: Array<[string, bigint]> = tokens.map(([mint, { raw }]) => [
    mint,
    raw,
  ]);
  if (solRaw !== 0n) {
    const sign = solRaw > 0n ? 1n : -1n;
    const stableOpposite = stables.some(([, { raw }]) => raw * sign < 0n);
    const otherOpposite = nonQuote.some(([, { raw }]) => raw * sign < 0n);
    if (stableOpposite && !otherOpposite) assets.push([WSOL_MINT, solRaw]);
  }
  if (!assets.length) return [];

  const trades: ClassifiedTrade[] = [];
  for (const [mint, raw] of assets) {
    const sign = raw > 0n ? 1n : -1n;
    const opposite = (value: bigint) => value * sign < 0n;
    const otherToken = [...deltas.tokens].some(
      ([other, delta]) => other !== mint && opposite(delta.raw),
    );
    const sol = mint !== WSOL_MINT && solRaw !== 0n && opposite(solRaw);
    if (!otherToken && !sol) continue;

    const stableUsd = stables
      .filter(([, delta]) => opposite(delta.raw))
      .reduce((sum, [, delta]) => sum + Math.abs(uiAmount(delta)), 0);
    const txUsd = stableUsd > 0 ? roundCents(stableUsd) : null;
    const sameSide = assets.filter(([, other]) => other * sign > 0n).length;
    // Stocks moving the same way share the other side too.
    const alone =
      sameSide === 1 &&
      !nonQuote.some(
        ([other, delta]) => other !== mint && delta.raw * sign > 0n,
      );
    const decimals = deltas.tokens.get(mint)?.decimals;
    trades.push({
      signature,
      at,
      mint,
      side: sign > 0n ? 'buy' : 'sell',
      usd: txUsd !== null && alone ? txUsd : null,
      txUsd,
      quantity:
        mint === WSOL_MINT
          ? solAmount(raw)
          : Math.abs(uiAmount({ raw, decimals: decimals ?? 0 })),
      sol: sol && alone && txUsd === null ? solAmount(solRaw) : null,
    });
  }
  return trades;
}

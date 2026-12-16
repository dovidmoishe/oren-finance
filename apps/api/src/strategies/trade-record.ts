import type {
  AssetRef,
  DecisionInputs,
  PaperRunBook,
} from '../../types/strategies';
import { shares, toUsd } from './paper-trades';

/**
 * A paper agent's trades with their results, and what each holding cost and
 * is worth, worked out from the fills it recorded. The agent reads this to
 * answer "how are you doing?" and "any mistakes?" from numbers rather than
 * recall. Results are in cash terms: a buy costs what left the book and a
 * sell returns what came back, so they add up to the book's own cash.
 * Average cost decides what a partial sale gave up.
 */

/**
 * Paper buys once paid a fixed 0.01 USDC fee on top of their amount. Fills
 * from then carry no `feeUsdcRaw`; fills since record `feeUsdcRaw: '0'`.
 */
const LEGACY_BUY_FEE_RAW = 10_000n;

/** One recorded `fill` event, as the run store returns it. */
export interface FillEvent {
  at: Date;
  payload: Record<string, unknown>;
}

export interface AgentTrade {
  at: string;
  side: 'buy' | 'sell';
  asset: string;
  shares: number;
  usd: number;
  /** What one share cost or fetched. */
  pricePerShare: number | null;
  /** `limit` when a limit stop sold it rather than the strategy. */
  cause: 'target' | 'limit';
  /** Sells only: what came back minus what those shares cost. Null when the buys are not on record. */
  resultUsd?: number | null;
  resultPct?: number | null;
}

export interface AgentHolding {
  asset: string;
  shares: number;
  /** What the shares still held cost. Null when the buys are not on record. */
  costUsd: number | null;
  /** Shares times the last close the agent decided on. Null without one. */
  valueUsd: number | null;
  /** The session of that close (YYYY-MM-DD). */
  valuedAtSession: string | null;
  resultUsd: number | null;
  resultPct: number | null;
}

export interface TradeRecord {
  /** Newest first. */
  trades: AgentTrade[];
  holdings: AgentHolding[];
  /** Sum of every sell's result. Null when any sell's result is unknown. */
  realizedUsd: number | null;
}

type Fill = {
  side: 'buy' | 'sell';
  asset: string;
  quantityRaw: bigint;
  usdcRaw: bigint;
  /** Fee paid on top of a buy's amount. */
  feeRaw: bigint;
  cause: 'target' | 'limit';
};

/** Reads a fill's payload; null for one that lacks what a result needs. */
export function parseFill(payload: Record<string, unknown>): Fill | null {
  const { side, asset, quantityRaw, usdcRaw, feeUsdcRaw, cause } = payload;
  if (side !== 'buy' && side !== 'sell') return null;
  if (typeof asset !== 'string') return null;
  const qty = rawInt(quantityRaw);
  const usdc = rawInt(usdcRaw);
  if (qty === null || usdc === null || qty <= 0n) return null;
  return {
    side,
    asset,
    quantityRaw: qty,
    usdcRaw: usdc,
    feeRaw: side === 'buy' ? (rawInt(feeUsdcRaw) ?? LEGACY_BUY_FEE_RAW) : 0n,
    cause: cause === 'limit' ? 'limit' : 'target',
  };
}

const rawInt = (v: unknown): bigint | null =>
  typeof v === 'string' && /^\d+$/.test(v) ? BigInt(v) : null;

const cents = (v: number) => Math.round(v * 100) / 100;
const pctOf = (result: bigint, base: bigint) =>
  base > 0n ? Math.round((1000 * toUsd(result)) / toUsd(base)) / 10 : null;

/**
 * Shares actually held and what they cost. `known` is false while some held
 * shares came from fills that are not on record; `broken` once the record
 * cannot match the book, so the cost is never trusted again.
 */
type Lot = { qty: bigint; cost: bigint; known: boolean; broken: boolean };

/**
 * `fills` are oldest first. `complete` says they start at the run's first
 * fill. When older ones were cut off, each asset's holding before the first
 * kept fill is worked back from the book: what it holds now, less the kept
 * buys, plus the kept sales. Its cost stays unknown until that real holding
 * is sold out, and the lifetime realized total stays unknown.
 */
export function tradeRecord(input: {
  fills: FillEvent[];
  complete: boolean;
  book: Pick<PaperRunBook, 'positions'>;
  refs: Record<string, AssetRef> | null;
  prices: DecisionInputs['prices'] | null;
  limit: number;
}): TradeRecord & { moreTrades: number } {
  const fills = input.fills.flatMap((event) => {
    const fill = parseFill(event.payload);
    return fill ? [{ at: event.at, fill }] : [];
  });
  const lots = new Map<string, Lot>();
  const lot = (asset: string): Lot => {
    const existing = lots.get(asset);
    if (existing) return existing;
    let start = 0n;
    if (!input.complete) {
      const held = rawInt(input.book.positions[asset]?.quantityRaw) ?? 0n;
      const net = fills.reduce(
        (sum, { fill }) =>
          fill.asset !== asset
            ? sum
            : fill.side === 'buy'
              ? sum + fill.quantityRaw
              : sum - fill.quantityRaw,
        0n,
      );
      start = held - net;
    }
    const created: Lot = {
      qty: start > 0n ? start : 0n,
      cost: 0n,
      known: start === 0n,
      broken: start < 0n,
    };
    lots.set(asset, created);
    return created;
  };
  const trades: AgentTrade[] = [];
  let realized = 0n;
  // Sales before the kept fills are missing, so their total is unknown.
  let realizedKnown = input.complete;

  for (const { at, fill } of fills) {
    const ref = input.refs?.[fill.asset];
    const held = lot(fill.asset);
    const count = shares(ref, fill.quantityRaw);
    const trade: AgentTrade = {
      at: at.toISOString(),
      side: fill.side,
      asset: fill.asset,
      shares: count,
      usd: cents(toUsd(fill.usdcRaw)),
      pricePerShare: null,
      cause: fill.cause,
    };
    if (fill.side === 'buy') {
      const spent = fill.usdcRaw + fill.feeRaw;
      held.qty += fill.quantityRaw;
      held.cost += spent;
      trade.pricePerShare = count > 0 ? cents(toUsd(spent) / count) : null;
    } else {
      trade.pricePerShare =
        count > 0 ? cents(toUsd(fill.usdcRaw) / count) : null;
      if (fill.quantityRaw > held.qty) held.broken = true;
      if (held.known && !held.broken) {
        const basis = (held.cost * fill.quantityRaw) / held.qty;
        const result = fill.usdcRaw - basis;
        trade.resultUsd = cents(toUsd(result));
        trade.resultPct = pctOf(result, basis);
        realized += result;
        held.cost -= basis;
      } else {
        trade.resultUsd = null;
        trade.resultPct = null;
        realizedKnown = false;
      }
      held.qty =
        fill.quantityRaw >= held.qty ? 0n : held.qty - fill.quantityRaw;
      // Really sold out: the next buy starts a fresh, fully recorded position.
      if (held.qty === 0n && !held.broken) {
        held.cost = 0n;
        held.known = true;
      }
    }
    trades.push(trade);
  }

  const holdings = Object.entries(input.book.positions).flatMap(
    ([asset, p]): AgentHolding[] => {
      const qty = rawInt(p.quantityRaw);
      if (qty === null || qty <= 0n) return [];
      const count = shares(input.refs?.[asset], qty);
      const held = lots.get(asset);
      // The recorded fills must account for exactly what the book holds.
      const cost =
        held?.known && !held.broken && held.qty === qty ? held.cost : null;
      const close = input.prices?.find(
        (x) => x.role === 'asset' && x.asset === asset,
      );
      const value =
        close?.lastClose != null ? cents(close.lastClose * count) : null;
      const costUsd = cost === null ? null : cents(toUsd(cost));
      const resultUsd =
        value !== null && costUsd !== null ? cents(value - costUsd) : null;
      return [
        {
          asset,
          shares: count,
          costUsd,
          valueUsd: value,
          valuedAtSession: value === null ? null : (close?.lastSession ?? null),
          resultUsd,
          resultPct:
            resultUsd !== null && costUsd
              ? Math.round((1000 * resultUsd) / costUsd) / 10
              : null,
        },
      ];
    },
  );

  const newest = trades.reverse();
  return {
    trades: newest.slice(0, input.limit),
    moreTrades: Math.max(0, newest.length - input.limit),
    holdings,
    realizedUsd: realizedKnown ? cents(toUsd(realized)) : null,
  };
}

/**
 * The book's money in USD: what it started with, its value at the last mark
 * and cash. Value and result are null
 * before the first mark; unknown is not zero.
 */
export function paperBookSummary(book: PaperRunBook) {
  const value = book.lastMarkUsd;
  const start = book.startingUsd ?? null;
  const resultUsd =
    value != null && start != null ? cents(value - start) : null;
  return {
    startingUsd: start,
    valueUsd: value == null ? null : cents(value),
    valuedAt: book.lastMarkAt,
    cashUsd: cents(toUsd(BigInt(book.cashUsdcRaw))),
    resultUsd,
    resultPct:
      resultUsd !== null && start
        ? Math.round((1000 * resultUsd) / start) / 10
        : null,
  };
}

/** What a skipped order was, from its payload: side, asset, size and the limit that stopped it. */
export function skipFacts(payload: Record<string, unknown>) {
  const usdc = rawInt(payload.usdcRaw);
  return {
    side: payload.side === 'sell' ? 'sell' : 'buy',
    asset: typeof payload.asset === 'string' ? payload.asset : null,
    usd: usdc === null ? null : cents(toUsd(usdc)),
    rule: typeof payload.rule === 'string' ? payload.rule : null,
  };
}

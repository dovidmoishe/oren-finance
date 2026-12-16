import type { AssetRef, DecisionPriceInput } from '../../types/strategies';
import { isNyseTradingDay } from '../paper/market-data';
import { priceModeOf } from './price-modes';
import type { RunRow } from './run-writes';
import { INDEX_REF, type StrategyMarket } from './strategy-market';

/** The New York calendar day `d` falls on, as YYYY-MM-DD: a run decides once per day. */
export const nyDay = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);

/** Class name only: messages can carry provider URLs. */
const errorName = (e: unknown) => (e instanceof Error ? e.name : 'NonError');

const DAY = 86_400_000;
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

/** The latest close read is older than the last completed NYSE session. */
export class StalePricesError extends Error {
  override name = 'StalePricesError';
}

/**
 * The last NYSE session that closed before the New York day `now` falls on,
 * as 00:00 UTC of its date. A decision in today's regular session must have
 * a close at least this recent.
 */
export function lastClosedSession(now: Date): number {
  let session = Date.parse(nyDay(now)) - DAY;
  while (!isNyseTradingDay(session)) session -= DAY;
  return session;
}

/** The closes a step decides on, and what could not be read. */
export interface Prices {
  closes: Record<string, number[]>;
  indexCloses: number[];
  /** Assets (and the index) with no usable series: unreadable, empty or stale. */
  missing: string[];
  /** Class name of the last read that failed; `EmptySeries` when none threw. */
  error: string;
  /** Every series read, for the decision's record. */
  inputs: DecisionPriceInput[];
}

type ReadRef = Parameters<StrategyMarket['closes']>[0] & {
  price?: AssetRef['price'];
};

/** The series a ref reads and how it is labelled; a pinned coin wins over anything else on the ref. */
function sourceOf(ref: ReadRef): Pick<
  DecisionPriceInput,
  'source' | 'coingeckoId' | 'mint'
> & {
  read: ReadRef;
} {
  if (ref.price)
    return {
      source: 'coingecko_token',
      coingeckoId: ref.price.coingeckoId,
      mint: ref.price.mint,
      read: { assetId: ref.assetId, coingeckoId: ref.price.coingeckoId },
    };
  if (ref.coingeckoId)
    return {
      source: 'coingecko_etf',
      coingeckoId: ref.coingeckoId,
      mint: null,
      read: ref,
    };
  return {
    source: 'stock_feed',
    coingeckoId: null,
    mint: ref.mint ?? null,
    read: ref,
  };
}

/** The series a run's asset is read from: its pinned coin, its ETF coin or the stock feed. */
export const priceReadRef = (ref: ReadRef): ReadRef => sourceOf(ref).read;

/**
 * Reads the daily closes a run decides on: each of its assets and the index.
 * Every series is read, so the job records each one that was missing; a read
 * that throws counts as missing, never as a failed step. A `coingecko_token`
 * run reads only its pinned coins and also needs each series, the index
 * included, to reach the last closed session: an older one counts as
 * missing, so the run waits rather than deciding on stale prices.
 */
export async function readPrices(
  market: StrategyMarket,
  run: Pick<RunRow, 'assets'>,
  refs: Record<string, AssetRef>,
  now: Date,
): Promise<Prices> {
  const strict = priceModeOf(refs) === 'coingecko_token';
  const fresh = lastClosedSession(now);
  const prices: Prices = {
    closes: {},
    indexCloses: [],
    missing: [],
    error: 'EmptySeries',
    inputs: [],
  };
  const read = async (
    name: string,
    role: DecisionPriceInput['role'],
    ref: ReadRef | undefined,
    label = name,
  ) => {
    if (!ref) {
      prices.missing.push(name);
      return [];
    }
    const { read: readRef, ...source } = sourceOf(ref);
    const input: DecisionPriceInput = {
      asset: label,
      role,
      ...source,
      sessions: 0,
      lastSession: null,
      lastClose: null,
    };
    prices.inputs.push(input);
    try {
      const series = await readSeries(market, readRef, now, strict);
      input.sessions = series.closes.length;
      input.lastSession = series.last === null ? null : isoDay(series.last);
      input.lastClose = series.closes.at(-1) ?? null;
      if (!series.closes.length) {
        prices.missing.push(name);
        return [];
      }
      if (strict && (series.last === null || series.last < fresh))
        throw new StalePricesError(`${name} last closed ${input.lastSession}`);
      return series.closes;
    } catch (e) {
      prices.error = errorName(e);
      prices.missing.push(name);
      return [];
    }
  };
  for (const asset of run.assets)
    prices.closes[asset] = await read(asset, 'asset', refs[asset]);
  prices.indexCloses = await read(INDEX_REF.assetId, 'index', INDEX_REF, 'QQQ');
  return prices;
}

/** Closes with the latest session's date when the market gives dates; a strict read requires them. */
async function readSeries(
  market: StrategyMarket,
  ref: ReadRef,
  now: Date,
  strict: boolean,
): Promise<{ closes: number[]; last: number | null }> {
  if (market.sessionCloses) {
    const rows = await market.sessionCloses(ref, now, SESSIONS);
    return {
      closes: rows.map((r) => r.close),
      last: rows.at(-1)?.session ?? null,
    };
  }
  if (strict) throw new StalePricesError('closes without session dates');
  return { closes: await market.closes(ref, now, SESSIONS), last: null };
}

/** Sessions of history every step reads. */
const SESSIONS = 300;

/** Share of assets whose latest close is at or above the mean of the 20 before it, as in the backtest. */
export function breadth(closes: Record<string, number[]>): number | null {
  const reads = Object.values(closes)
    .filter((c) => c.length >= 21)
    .map((c) => {
      const prior = c.slice(-21, -1);
      return c[c.length - 1] >= prior.reduce((s, v) => s + v, 0) / prior.length;
    });
  return reads.length
    ? (100 * reads.filter(Boolean).length) / reads.length
    : null;
}

import type { AssetRef } from '../../types/strategies';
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

/** The closes a step decides on, and what could not be read. */
export interface Prices {
  closes: Record<string, number[]>;
  indexCloses: number[];
  missing: string[];
  /** Class name of the last read that threw; `EmptySeries` when none threw. */
  error: string;
}

/**
 * Reads the daily closes a run decides on: each of its assets and the index.
 * Every series is read, so the job records each one that was missing; a read
 * that throws counts as missing, never as a failed step.
 */
export async function readPrices(
  market: StrategyMarket,
  run: Pick<RunRow, 'assets'>,
  refs: Record<string, AssetRef>,
  now: Date,
): Promise<Prices> {
  const prices: Prices = {
    closes: {},
    indexCloses: [],
    missing: [],
    error: 'EmptySeries',
  };
  const read = async (
    name: string,
    ref: Parameters<StrategyMarket['closes']>[0],
  ) => {
    try {
      const series = await market.closes(ref, now, 300);
      if (!series.length) prices.missing.push(name);
      return series;
    } catch (e) {
      prices.error = errorName(e);
      prices.missing.push(name);
      return [];
    }
  };
  for (const asset of run.assets)
    prices.closes[asset] = await read(asset, refs[asset]);
  prices.indexCloses = await read(INDEX_REF.assetId, INDEX_REF);
  return prices;
}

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

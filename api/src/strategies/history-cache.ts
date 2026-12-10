/**
 * Daily history for the strategy gates: the Tiingo closes cached by
 * `scripts/paper-market-backtest.ts --long-history` (split- and
 * dividend-adjusted). Makes no requests: a ticker without a cache file is
 * reported, not fetched. Scripts and the draft worker share this loader.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sessionCandles, type BacktestAsset } from '../paper/backtest';
import type { StrategyData } from './engine';

/** A ticker the gates have no cached history for. */
export class MissingHistoryError extends Error {
  constructor(
    readonly ticker: string,
    readonly cached: string[],
  ) {
    super(`No cached history for ${ticker}. Cached: ${cached.join(', ')}`);
    this.name = 'MissingHistoryError';
  }
}

export function cachedTickers(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return [
    ...new Set(
      readdirSync(dir)
        .map((f) => /^tiingo-(.+)-1998-01-01-\d{4}-\d{2}-\d{2}\.json$/.exec(f))
        .filter((m): m is RegExpExecArray => m !== null)
        .map((m) => m[1]),
    ),
  ].sort();
}

function cacheFile(ticker: string, dir: string) {
  const files = existsSync(dir)
    ? readdirSync(dir)
        .filter(
          (f) =>
            f.startsWith(`tiingo-${ticker}-1998-01-01-`) &&
            /-\d{4}-\d{2}-\d{2}\.json$/.test(f),
        )
        .sort()
    : [];
  if (!files.length) throw new MissingHistoryError(ticker, cachedTickers(dir));
  return join(dir, files.at(-1)!); // non-empty, checked above
}

export function loadAsset(
  ticker: string,
  roundTripBps: number,
  dir: string,
): BacktestAsset {
  const bars = (
    JSON.parse(readFileSync(cacheFile(ticker, dir), 'utf8')) as {
      value: Parameters<typeof sessionCandles>[0];
    }
  ).value;
  return { asset: ticker, ticker, roundTripBps, ...sessionCandles(bars) };
}

/**
 * Round trip (buy then sell) through Jupiter for tokenized stocks, measured
 * at 72 and 75 bps on two $900-1,000 fills in the PR 142 paper lab
 * (five-ai-v1 mixed round). Two samples: replace with per-asset medians
 * once the paper lab records more quotes.
 */
export const MEASURED_ROUND_TRIP_BPS = 75;

export function loadStrategyData(
  tickers: string[],
  dir: string,
  indexTicker = 'QQQ',
  roundTripBps: number | Record<string, number> = MEASURED_ROUND_TRIP_BPS,
): StrategyData & { lastAt: number } {
  const cost = (t: string) =>
    typeof roundTripBps === 'number'
      ? roundTripBps
      : (roundTripBps[t] ?? MEASURED_ROUND_TRIP_BPS);
  const assets = tickers.map((t) => loadAsset(t, cost(t), dir));
  const index = (
    assets.find((a) => a.ticker === indexTicker) ??
    loadAsset(indexTicker, 10, dir)
  ).daily;
  const lastAt = Math.max(...assets.map((a) => +a.daily.at(-1)!.timestamp));
  return { assets, index, lastAt };
}

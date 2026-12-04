/**
 * Loads the Tiingo daily history cached by `paper-market-backtest.ts
 * --long-history` (split- and dividend-adjusted) as strategy data. Makes no
 * requests: a ticker without a cache file is reported, not fetched.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sessionCandles, type BacktestAsset } from '../src/paper/backtest';
import type { StrategyData } from '../src/strategies/engine';

export const CACHE_DIR = join(__dirname, '../.cache/paper-backtest');

export function cachedTickers(dir = CACHE_DIR): string[] {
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
  const files = readdirSync(dir)
    .filter((f) => f.startsWith(`tiingo-${ticker}-1998-01-01-`))
    .sort();
  if (!files.length)
    throw new Error(
      `No cached history for ${ticker}. Cached: ${cachedTickers(dir).join(', ')}`,
    );
  return join(dir, files.at(-1)!);
}

export function loadAsset(
  ticker: string,
  roundTripBps = 10,
  dir = CACHE_DIR,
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
  indexTicker = 'QQQ',
  dir = CACHE_DIR,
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

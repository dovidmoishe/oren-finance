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

export function loadStrategyData(
  tickers: string[],
  indexTicker = 'QQQ',
  dir = CACHE_DIR,
): StrategyData & { lastAt: number } {
  const assets = tickers.map((t) => loadAsset(t, 10, dir));
  const index = (
    assets.find((a) => a.ticker === indexTicker) ??
    loadAsset(indexTicker, 10, dir)
  ).daily;
  const lastAt = Math.max(...assets.map((a) => +a.daily.at(-1)!.timestamp));
  return { assets, index, lastAt };
}

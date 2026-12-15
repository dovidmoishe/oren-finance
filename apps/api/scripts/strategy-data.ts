/**
 * The gates' cached daily history for scripts, read from `apps/api/.cache`. The
 * loader lives in `src/strategies/history-cache.ts`, shared with the draft
 * worker.
 */
import { join } from 'node:path';
import type { BacktestAsset } from '../src/paper/backtest';
import type { StrategyData } from '../src/strategies/engine';
import * as cache from '../src/strategies/history-cache';

export { MEASURED_ROUND_TRIP_BPS } from '../src/strategies/history-cache';

export const CACHE_DIR = join(__dirname, '../.cache/paper-backtest');

export const cachedTickers = (dir = CACHE_DIR): string[] =>
  cache.cachedTickers(dir);

export const loadAsset = (
  ticker: string,
  roundTripBps = 10,
  dir = CACHE_DIR,
): BacktestAsset => cache.loadAsset(ticker, roundTripBps, dir);

export const loadStrategyData = (
  tickers: string[],
  indexTicker = 'QQQ',
  dir = CACHE_DIR,
  roundTripBps: number | Record<string, number> = cache.MEASURED_ROUND_TRIP_BPS,
): StrategyData & { lastAt: number } =>
  cache.loadStrategyData(tickers, dir, indexTicker, roundTripBps);

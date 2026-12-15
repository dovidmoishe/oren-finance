/**
 * Refreshes the strategy gates' history for the stocks Oren lists.
 * Runs from the API image on the host timer (`scripts/ops/refresh-strategy-history.sh`):
 *
 *   node dist/src/strategies/history-refresh.cli.js --dir /history --token-file /run/tiingo-token
 *
 * The Tiingo token is read from a file so it never appears in a command line,
 * an environment listing or a log.
 */
import { Logger } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { refreshHistory, type StockListing } from './history-refresh';
import { fetchTiingoDaily } from './tiingo';

const logger = new Logger('StrategyHistoryRefresh');

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** One page of `GET /api/stocks`, keeping only what the refresh uses. */
export function parseStocksPage(body: unknown): {
  stocks: StockListing[];
  hasMore: boolean;
} {
  if (!isRecord(body) || !Array.isArray(body.items))
    throw new Error('Unexpected stocks response');
  const stocks = body.items.flatMap((item: unknown): StockListing[] =>
    isRecord(item) && typeof item.ticker === 'string' && item.ticker.trim()
      ? [
          {
            ticker: item.ticker.trim(),
            name: typeof item.name === 'string' ? item.name : item.ticker,
            liquidityUsd:
              typeof item.liquidity === 'number' &&
              Number.isFinite(item.liquidity)
                ? item.liquidity
                : null,
          },
        ]
      : [],
  );
  const hasMore = isRecord(body.pagination) && body.pagination.hasMore === true;
  return { stocks, hasMore };
}

async function listStocks(url: string): Promise<StockListing[]> {
  const stocks: StockListing[] = [];
  for (let page = 1; page <= 50; page += 1) {
    const pageUrl = new URL(url);
    pageUrl.searchParams.set('limit', '50');
    pageUrl.searchParams.set('page', String(page));
    const response = await fetch(pageUrl, {
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok)
      throw new Error(`Stocks list failed with ${response.status}`);
    const parsed = parseStocksPage(await response.json());
    stocks.push(...parsed.stocks);
    if (!parsed.hasMore) break;
  }
  return stocks;
}

async function main() {
  const { values } = parseArgs({
    options: {
      dir: { type: 'string' },
      'token-file': { type: 'string' },
      'stocks-url': {
        type: 'string',
        default: 'https://api.oren.finance/api/stocks',
      },
      'max-requests': { type: 'string', default: '40' },
      'max-age-days': { type: 'string', default: '7' },
      'retry-missing-days': { type: 'string', default: '30' },
      'delay-ms': { type: 'string', default: '1500' },
    },
  });
  if (!values.dir || !values['token-file'])
    throw new Error('--dir and --token-file are required');
  const token = readFileSync(values['token-file'], 'utf8').trim();
  if (!token) throw new Error('The Tiingo token file is empty');
  const int = (name: keyof typeof values) => {
    const n = Number(values[name]);
    if (!Number.isInteger(n) || n < 0)
      throw new Error(`--${name} must be a whole number`);
    return n;
  };

  const stocks = await listStocks(values['stocks-url']);
  logger.log('Listed stocks', { count: stocks.length });
  const result = await refreshHistory({
    dir: values.dir,
    stocks,
    fetchDaily: (ticker, start, end) =>
      fetchTiingoDaily(token, ticker, start, end),
    now: new Date(),
    maxRequests: int('max-requests'),
    maxAgeDays: int('max-age-days'),
    retryMissingDays: int('retry-missing-days'),
    delayMs: int('delay-ms'),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    log: (message, fields) => logger.warn(message, fields),
  });
  logger.log('Strategy history refreshed', {
    fetched: result.fetched.length,
    missing: result.missing,
    failed: result.failed,
    rateLimited: result.rateLimited,
    remaining: result.remaining,
    universe: result.universe,
  });
  if (result.failed.length && !result.fetched.length) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((error: unknown) => {
    logger.error(
      'Strategy history refresh failed',
      error instanceof Error ? `${error.name}: ${error.message}` : 'unknown',
    );
    process.exitCode = 1;
  });
}

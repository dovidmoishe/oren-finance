/**
 * Keeps the strategy gates' daily history in step with the stocks Oren lists.
 * Each run refreshes the stalest tickers within a request budget, so a timer
 * can call it every hour without passing Tiingo's hourly and daily limits.
 * Files keep the name and `{ savedAt, value }` shape `history-cache.ts` reads,
 * and `universe.json` indexes what is there for the agent.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  TiingoRateLimitError,
  TiingoUnknownTickerError,
  tiingoTicker,
  type DailyBar,
} from './tiingo';

export const HISTORY_START = '1998-01-01';
export const UNIVERSE_FILE = 'universe.json';
const MISSING_FILE = 'missing.json';
const DAY_MS = 86_400_000;

/** Fewer sessions than this cannot pass the gates, so the ticker is skipped. */
export const MIN_SESSIONS = 60;

/** Benchmarks the gates and the agent always need, whatever Oren lists. */
export const BENCHMARKS: readonly StockListing[] = [
  { ticker: 'QQQ', name: 'Invesco QQQ (Nasdaq-100)', liquidityUsd: null },
  { ticker: 'SPY', name: 'SPDR S&P 500 ETF', liquidityUsd: null },
  { ticker: 'XLB', name: 'Materials sector ETF', liquidityUsd: null },
  {
    ticker: 'XLC',
    name: 'Communication services sector ETF',
    liquidityUsd: null,
  },
  { ticker: 'XLE', name: 'Energy sector ETF', liquidityUsd: null },
  { ticker: 'XLF', name: 'Financials sector ETF', liquidityUsd: null },
  { ticker: 'XLI', name: 'Industrials sector ETF', liquidityUsd: null },
  { ticker: 'XLK', name: 'Technology sector ETF', liquidityUsd: null },
  { ticker: 'XLP', name: 'Consumer staples sector ETF', liquidityUsd: null },
  { ticker: 'XLRE', name: 'Real estate sector ETF', liquidityUsd: null },
  { ticker: 'XLU', name: 'Utilities sector ETF', liquidityUsd: null },
  { ticker: 'XLV', name: 'Health care sector ETF', liquidityUsd: null },
  {
    ticker: 'XLY',
    name: 'Consumer discretionary sector ETF',
    liquidityUsd: null,
  },
];

/** A stock Oren lists, as the refresh needs it. */
export interface StockListing {
  ticker: string;
  name: string;
  liquidityUsd: number | null;
}

/** One ticker the gates can test, as the agent sees it. */
export interface UniverseEntry extends StockListing {
  from: string;
  to: string;
  sessions: number;
}

export interface RefreshOptions {
  dir: string;
  stocks: StockListing[];
  fetchDaily: (
    ticker: string,
    start: string,
    end: string,
  ) => Promise<DailyBar[]>;
  now: Date;
  /** Requests this run may make; keep under Tiingo's hourly limit. */
  maxRequests: number;
  /** A file older than this is refetched. */
  maxAgeDays: number;
  /** A ticker Tiingo had no usable history for is asked again after this. */
  retryMissingDays: number;
  delayMs: number;
  sleep: (ms: number) => Promise<void>;
  log: (message: string, fields: Record<string, unknown>) => void;
}

export interface RefreshResult {
  fetched: string[];
  missing: string[];
  failed: string[];
  rateLimited: boolean;
  /** Tickers still due after this run. */
  remaining: number;
  universe: number;
}

const day = (d: Date) => d.toISOString().slice(0, 10);
const fileName = (ticker: string, end: string) =>
  `tiingo-${ticker}-${HISTORY_START}-${end}.json`;
const FILE_RE = new RegExp(
  `^tiingo-(.+)-${HISTORY_START}-(\\d{4}-\\d{2}-\\d{2})\\.json$`,
);

/** Saved files per ticker, newest last. */
function savedFiles(dir: string): Map<string, string[]> {
  const byTicker = new Map<string, string[]>();
  for (const f of existsSync(dir) ? readdirSync(dir).sort() : []) {
    const m = FILE_RE.exec(f);
    if (m) byTicker.set(m[1], [...(byTicker.get(m[1]) ?? []), f]);
  }
  return byTicker;
}

function readJson(path: string): unknown {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null; // a torn or hand-edited index is rebuilt below
  }
}

function writeJsonAtomic(path: string, value: unknown) {
  writeFileSync(`${path}.tmp`, JSON.stringify(value));
  renameSync(`${path}.tmp`, path);
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function readMissing(dir: string): Map<string, string> {
  const raw = readJson(join(dir, MISSING_FILE));
  if (!isRecord(raw)) return new Map();
  return new Map(
    Object.entries(raw).filter(
      (e): e is [string, string] => typeof e[1] === 'string',
    ),
  );
}

/** The saved index, keyed by ticker; empty when missing or unreadable. */
export function readUniverse(dir: string): Map<string, UniverseEntry> {
  const raw = readJson(join(dir, UNIVERSE_FILE));
  const rows = Array.isArray(raw) ? raw : [];
  return new Map(
    rows.flatMap((r: unknown): [string, UniverseEntry][] =>
      isRecord(r) &&
      typeof r.ticker === 'string' &&
      typeof r.name === 'string' &&
      typeof r.from === 'string' &&
      typeof r.to === 'string' &&
      typeof r.sessions === 'number'
        ? [
            [
              r.ticker,
              {
                ticker: r.ticker,
                name: r.name,
                liquidityUsd:
                  typeof r.liquidityUsd === 'number' ? r.liquidityUsd : null,
                from: r.from,
                to: r.to,
                sessions: r.sessions,
              },
            ],
          ]
        : [],
    ),
  );
}

/** First date, last date and count of the bars in a saved file. */
function spanOf(
  path: string,
): Pick<UniverseEntry, 'from' | 'to' | 'sessions'> | null {
  const raw = readJson(path);
  const bars = isRecord(raw) && Array.isArray(raw.value) ? raw.value : [];
  const dates = bars.flatMap((b: unknown) =>
    isRecord(b) && typeof b.date === 'string' ? [b.date.slice(0, 10)] : [],
  );
  return dates.length
    ? { from: dates[0], to: dates.at(-1) ?? dates[0], sessions: dates.length }
    : null;
}

/** Benchmarks first, then Oren's stocks by liquidity, one row per ticker. */
export function refreshOrder(stocks: StockListing[]): StockListing[] {
  const seen = new Set<string>();
  const byLiquidity = [...stocks].sort(
    (a, b) => (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1),
  );
  return [...BENCHMARKS, ...byLiquidity].flatMap((s) => {
    const ticker = tiingoTicker(s.ticker);
    if (seen.has(ticker)) return [];
    seen.add(ticker);
    const listed = stocks.find((x) => tiingoTicker(x.ticker) === ticker);
    return [{ ...s, ...listed, ticker }];
  });
}

export async function refreshHistory(
  o: RefreshOptions,
): Promise<RefreshResult> {
  mkdirSync(o.dir, { recursive: true });
  const today = day(o.now);
  const files = savedFiles(o.dir);
  const missing = readMissing(o.dir);
  const universe = readUniverse(o.dir);
  const ageDays = (date: string) => (+o.now - Date.parse(date)) / DAY_MS;

  const listings = refreshOrder(o.stocks);
  const due = listings
    .filter((s) => {
      const checked = missing.get(s.ticker);
      if (checked && ageDays(checked) < o.retryMissingDays) return false;
      const last = files.get(s.ticker)?.at(-1);
      const saved = last ? FILE_RE.exec(last)?.[2] : undefined;
      return !saved || ageDays(saved) >= o.maxAgeDays;
    })
    // Never-fetched tickers first, then the stalest.
    .sort((a, b) => {
      const at = (t: string) => files.get(t)?.at(-1) ?? '';
      return at(a.ticker).localeCompare(at(b.ticker));
    });

  const result: RefreshResult = {
    fetched: [],
    missing: [],
    failed: [],
    rateLimited: false,
    remaining: 0,
    universe: 0,
  };
  let requests = 0;
  for (const stock of due) {
    if (requests >= o.maxRequests) break;
    if (requests > 0) await o.sleep(o.delayMs);
    requests += 1;
    try {
      const bars = await o.fetchDaily(stock.ticker, HISTORY_START, today);
      if (bars.length < MIN_SESSIONS) {
        missing.set(stock.ticker, today);
        result.missing.push(stock.ticker);
        continue;
      }
      const name = fileName(stock.ticker, today);
      writeJsonAtomic(join(o.dir, name), {
        savedAt: o.now.toISOString(),
        value: bars,
      });
      for (const old of files.get(stock.ticker) ?? [])
        if (old !== name) rmSync(join(o.dir, old), { force: true });
      files.set(stock.ticker, [name]);
      missing.delete(stock.ticker);
      universe.set(stock.ticker, {
        ...stock,
        from: bars[0].date.slice(0, 10),
        to: (bars.at(-1) ?? bars[0]).date.slice(0, 10),
        sessions: bars.length,
      });
      result.fetched.push(stock.ticker);
    } catch (error) {
      if (error instanceof TiingoRateLimitError) {
        result.rateLimited = true;
        o.log('Tiingo rate limit reached; stopping this run', {
          ticker: stock.ticker,
        });
        break;
      }
      if (error instanceof TiingoUnknownTickerError) {
        missing.set(stock.ticker, today);
        result.missing.push(stock.ticker);
        continue;
      }
      result.failed.push(stock.ticker);
      o.log('History fetch failed', {
        ticker: stock.ticker,
        error:
          error instanceof Error
            ? `${error.name}: ${error.message}`
            : 'unknown',
      });
    }
  }
  result.remaining = due.length - result.fetched.length - result.missing.length;

  // Index every saved ticker, with the latest names and liquidity.
  const listed = new Map(listings.map((s) => [s.ticker, s]));
  const entries: UniverseEntry[] = [];
  for (const [ticker, names] of files) {
    const meta = listed.get(ticker) ?? universe.get(ticker);
    const known = universe.get(ticker);
    const span = known ?? spanOf(join(o.dir, names.at(-1) ?? ''));
    if (!span) continue;
    entries.push({
      ticker,
      name: meta?.name ?? ticker,
      liquidityUsd: meta?.liquidityUsd ?? null,
      from: span.from,
      to: span.to,
      sessions: span.sessions,
    });
  }
  entries.sort((a, b) => a.ticker.localeCompare(b.ticker));
  writeJsonAtomic(join(o.dir, UNIVERSE_FILE), entries);
  writeJsonAtomic(join(o.dir, MISSING_FILE), Object.fromEntries(missing));
  result.universe = entries.length;
  return result;
}

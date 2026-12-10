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
import { COINGECKO_ETF_COINS } from '../coingecko/coingecko.client';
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

/**
 * Benchmarks the gates compare against but Oren cannot trade: only ETFs with a
 * tokenized version (the reviewed xStock list) can be held by a strategy.
 */
export const REFERENCE_ONLY: ReadonlySet<string> = new Set(
  BENCHMARKS.map((b) => b.ticker).filter((t) => !COINGECKO_ETF_COINS[t]),
);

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

/**
 * Writes beside the target under a name no reader matches (the loader picks
 * `tiingo-*.json` files), then renames into place.
 */
function writeJsonAtomic(dir: string, name: string, value: unknown) {
  const temp = join(dir, `.partial-${name}`);
  writeFileSync(temp, JSON.stringify(value));
  renameSync(temp, join(dir, name));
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

/** Oren's spelling, kept as the asset's identity: BRK.B stays BRK.B. */
const orenTicker = (ticker: string) => ticker.trim().toUpperCase();

/** Benchmarks first, then Oren's stocks by liquidity, one row per ticker. */
export function refreshOrder(stocks: StockListing[]): StockListing[] {
  const seen = new Set<string>();
  const byLiquidity = [...stocks].sort(
    (a, b) => (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1),
  );
  return [...BENCHMARKS, ...byLiquidity].flatMap((s) => {
    const ticker = orenTicker(s.ticker);
    if (seen.has(ticker)) return [];
    seen.add(ticker);
    const listed = stocks.find((x) => orenTicker(x.ticker) === ticker);
    return [{ ...s, ...listed, ticker }];
  });
}

/** The date in a ticker's newest saved file, or null if it has none. */
function savedOn(files: Map<string, string[]>, ticker: string) {
  const last = files.get(ticker)?.at(-1);
  return (last && FILE_RE.exec(last)?.[2]) || null;
}

/**
 * Tickers to fetch, in order: benchmarks first (the gates need them), then
 * never-saved tickers, then the stalest file. Skips files newer than
 * maxAgeDays and tickers recently found to have no history.
 */
export function dueTickers(
  listings: StockListing[],
  files: Map<string, string[]>,
  missing: Map<string, string>,
  o: Pick<RefreshOptions, 'now' | 'maxAgeDays' | 'retryMissingDays'>,
): StockListing[] {
  const ageDays = (date: string) => (+o.now - Date.parse(date)) / DAY_MS;
  const benchmark = new Set(BENCHMARKS.map((b) => b.ticker));
  const rank = (s: StockListing) => [
    benchmark.has(s.ticker) ? 0 : 1,
    savedOn(files, s.ticker) ?? '',
  ];
  return listings
    .filter((s) => {
      const checked = missing.get(s.ticker);
      if (checked && ageDays(checked) < o.retryMissingDays) return false;
      const saved = savedOn(files, s.ticker);
      return !saved || ageDays(saved) >= o.maxAgeDays;
    })
    .map((s, i) => ({ s, i, r: rank(s) }))
    .sort(
      (a, b) =>
        Number(a.r[0]) - Number(b.r[0]) ||
        String(a.r[1]).localeCompare(String(b.r[1])) ||
        a.i - b.i,
    )
    .map((x) => x.s);
}

type Outcome =
  | { kind: 'saved'; entry: UniverseEntry; file: string }
  | { kind: 'missing' }
  | { kind: 'failed'; error: string }
  | { kind: 'rateLimited' };

/** Fetches one ticker and, when it has enough history, saves it. */
async function refreshOne(
  stock: StockListing,
  o: RefreshOptions,
): Promise<Outcome> {
  const today = day(o.now);
  let bars: DailyBar[];
  try {
    bars = await o.fetchDaily(tiingoTicker(stock.ticker), HISTORY_START, today);
  } catch (error) {
    if (error instanceof TiingoRateLimitError) return { kind: 'rateLimited' };
    if (error instanceof TiingoUnknownTickerError) return { kind: 'missing' };
    return {
      kind: 'failed',
      error:
        error instanceof Error ? `${error.name}: ${error.message}` : 'unknown',
    };
  }
  if (bars.length < MIN_SESSIONS) return { kind: 'missing' };
  const file = fileName(stock.ticker, today);
  writeJsonAtomic(o.dir, file, { savedAt: o.now.toISOString(), value: bars });
  return {
    kind: 'saved',
    file,
    entry: {
      ...stock,
      from: bars[0].date.slice(0, 10),
      to: (bars.at(-1) ?? bars[0]).date.slice(0, 10),
      sessions: bars.length,
    },
  };
}

/** Removes a ticker's older files, and any saved under Tiingo's spelling. */
function pruneOld(
  dir: string,
  files: Map<string, string[]>,
  ticker: string,
  keep: string,
) {
  for (const key of new Set([ticker, tiingoTicker(ticker)])) {
    for (const old of files.get(key) ?? [])
      if (old !== keep) rmSync(join(dir, old), { force: true });
    files.delete(key);
  }
  files.set(ticker, [keep]);
}

/** One index row per saved ticker, with the latest names and liquidity. */
export function buildIndex(
  dir: string,
  files: Map<string, string[]>,
  listings: StockListing[],
  known: Map<string, UniverseEntry>,
): UniverseEntry[] {
  const listed = new Map(listings.map((s) => [s.ticker, s]));
  const entries: UniverseEntry[] = [];
  for (const [ticker, names] of files) {
    const meta = listed.get(ticker) ?? known.get(ticker);
    const span = known.get(ticker) ?? spanOf(join(dir, names.at(-1) ?? ''));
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
  return entries.sort((a, b) => a.ticker.localeCompare(b.ticker));
}

export async function refreshHistory(
  o: RefreshOptions,
): Promise<RefreshResult> {
  mkdirSync(o.dir, { recursive: true });
  const today = day(o.now);
  const files = savedFiles(o.dir);
  const missing = readMissing(o.dir);
  const universe = readUniverse(o.dir);
  const listings = refreshOrder(o.stocks);
  const due = dueTickers(listings, files, missing, o);

  const result: RefreshResult = {
    fetched: [],
    missing: [],
    failed: [],
    rateLimited: false,
    remaining: 0,
    universe: 0,
  };
  for (const [i, stock] of due.slice(0, o.maxRequests).entries()) {
    if (i > 0) await o.sleep(o.delayMs);
    const outcome = await refreshOne(stock, o);
    if (outcome.kind === 'rateLimited') {
      result.rateLimited = true;
      o.log('Tiingo rate limit reached; stopping this run', {
        ticker: stock.ticker,
      });
      break;
    }
    if (outcome.kind === 'missing') {
      missing.set(stock.ticker, today);
      result.missing.push(stock.ticker);
    } else if (outcome.kind === 'failed') {
      result.failed.push(stock.ticker);
      o.log('History fetch failed', {
        ticker: stock.ticker,
        error: outcome.error,
      });
    } else {
      pruneOld(o.dir, files, stock.ticker, outcome.file);
      missing.delete(stock.ticker);
      universe.set(stock.ticker, outcome.entry);
      result.fetched.push(stock.ticker);
    }
  }
  result.remaining = due.length - result.fetched.length - result.missing.length;

  const entries = buildIndex(o.dir, files, listings, universe);
  writeJsonAtomic(o.dir, UNIVERSE_FILE, entries);
  writeJsonAtomic(o.dir, MISSING_FILE, Object.fromEntries(missing));
  result.universe = entries.length;
  return result;
}

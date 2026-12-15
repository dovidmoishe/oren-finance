import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cachedTickers, loadAsset } from './history-cache';
import {
  BENCHMARKS,
  dueTickers,
  refreshHistory,
  refreshOrder,
  type RefreshOptions,
  type StockListing,
} from './history-refresh';
import {
  TiingoRateLimitError,
  TiingoRequestError,
  TiingoUnknownTickerError,
  type DailyBar,
} from './tiingo';

const NOW = new Date('2026-12-10T12:00:00Z');

/** `n` weekday bars ending 2026-12-09. */
function bars(n = 80): DailyBar[] {
  const out: DailyBar[] = [];
  for (let t = Date.parse('2026-12-09'); out.length < n; t -= 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    const date = `${d.toISOString().slice(0, 10)}T00:00:00.000Z`;
    out.unshift({
      date,
      open: 10,
      high: 11,
      low: 9,
      close: 10.5,
      volume: 1000,
    });
  }
  return out;
}

const stock = (
  ticker: string,
  liquidityUsd: number | null = null,
): StockListing => ({
  ticker,
  name: `${ticker} Inc`,
  liquidityUsd,
});

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'history-refresh-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function run(over: Partial<RefreshOptions> = {}) {
  const fetchDaily = jest.fn((ticker: string) => {
    void ticker;
    return Promise.resolve(bars());
  });
  const sleep = jest.fn(() => Promise.resolve());
  const log = jest.fn();
  const options: RefreshOptions = {
    dir,
    stocks: [],
    fetchDaily,
    now: NOW,
    maxRequests: 100,
    maxAgeDays: 7,
    retryMissingDays: 30,
    delayMs: 10,
    sleep,
    log,
    ...over,
  };
  return { promise: refreshHistory(options), fetchDaily, sleep, log };
}

const universe = () =>
  JSON.parse(readFileSync(join(dir, 'universe.json'), 'utf8')) as Array<{
    ticker: string;
    name: string;
    liquidityUsd: number | null;
    sessions: number;
  }>; // written by refreshHistory in this test

describe('refreshOrder', () => {
  it('puts the benchmarks first, then stocks by liquidity, spelled as Oren does', () => {
    const order = refreshOrder([
      stock('AAPL', 10),
      stock('BRK.B', 50),
      stock('QQQ', 999),
      stock('PRIV'),
    ]).map((s) => s.ticker);
    expect(order.slice(0, BENCHMARKS.length)).toEqual(
      BENCHMARKS.map((b) => b.ticker),
    );
    expect(order.slice(BENCHMARKS.length)).toEqual(['BRK.B', 'AAPL', 'PRIV']);
  });
});

describe('refreshHistory', () => {
  it('saves files the gates can load and indexes them', async () => {
    const { promise } = run({
      stocks: [stock('XOM', 80_000), stock('BRK.B', 5)],
    });
    const result = await promise;

    expect(result.fetched).toContain('XOM');
    expect(result.fetched).toContain('BRK.B');
    expect(cachedTickers(dir)).toContain('XOM');
    const asset = loadAsset('XOM', 75, dir);
    expect(asset.daily.length).toBeGreaterThan(50);
    expect(universe().find((e) => e.ticker === 'XOM')).toEqual({
      ticker: 'XOM',
      name: 'XOM Inc',
      liquidityUsd: 80_000,
      from: bars()[0].date.slice(0, 10),
      to: '2026-12-09',
      sessions: 80,
    });
    expect(universe().find((e) => e.ticker === 'QQQ')?.name).toMatch(/QQQ/);
  });

  it('keeps one file per ticker and skips ones refreshed within maxAgeDays', async () => {
    writeFileSync(
      join(dir, 'tiingo-XOM-1998-01-01-2026-11-01.json'),
      JSON.stringify({ savedAt: '2026-11-01', value: bars() }),
    );
    writeFileSync(
      join(dir, 'tiingo-AAPL-1998-01-01-2026-12-08.json'),
      JSON.stringify({ savedAt: '2026-12-08', value: bars(70) }),
    );
    const { promise, fetchDaily } = run({
      stocks: [stock('XOM', 1), stock('AAPL', 2)],
    });
    await promise;

    const fetched = fetchDaily.mock.calls.map((c) => c[0]);
    expect(fetched).toContain('XOM');
    expect(fetched).not.toContain('AAPL');
    expect(readdirSync(dir).filter((f) => f.includes('-XOM-'))).toEqual([
      'tiingo-XOM-1998-01-01-2026-12-10.json',
    ]);
    // An existing file the index has not seen is indexed from the file.
    expect(universe().find((e) => e.ticker === 'AAPL')).toMatchObject({
      name: 'AAPL Inc',
      liquidityUsd: 2,
      sessions: 70,
    });
  });

  it('spends at most maxRequests, fetching never-saved tickers first', async () => {
    writeFileSync(
      join(dir, 'tiingo-XOM-1998-01-01-2026-11-01.json'),
      JSON.stringify({ savedAt: '2026-11-01', value: bars() }),
    );
    const stocks = [stock('XOM', 100), stock('NEW', 1)];
    const { promise, fetchDaily, sleep } = run({
      stocks,
      maxRequests: BENCHMARKS.length + 1,
    });
    const result = await promise;

    const fetched = fetchDaily.mock.calls.map((c) => c[0]);
    expect(fetched).toHaveLength(BENCHMARKS.length + 1);
    expect(fetched).toContain('NEW');
    expect(fetched).not.toContain('XOM');
    expect(result.remaining).toBe(1);
    expect(sleep).toHaveBeenCalledTimes(BENCHMARKS.length);
  });

  it('stops at the rate limit and keeps what it saved', async () => {
    let calls = 0;
    const { promise } = run({
      stocks: [stock('XOM', 1)],
      fetchDaily: () =>
        ++calls > 2
          ? Promise.reject(new TiingoRateLimitError())
          : Promise.resolve(bars()),
    });
    const result = await promise;

    expect(result.rateLimited).toBe(true);
    expect(result.fetched).toHaveLength(2);
    expect(calls).toBe(3);
    expect(universe()).toHaveLength(2);
  });

  it('remembers tickers without history and asks again only after retryMissingDays', async () => {
    const fetchDaily = (ticker: string) =>
      ticker === 'OPENAI'
        ? Promise.reject(new TiingoUnknownTickerError(ticker))
        : ticker === 'TINY'
          ? Promise.resolve(bars(10))
          : Promise.resolve(bars());
    const stocks = [stock('OPENAI'), stock('TINY')];
    const first = await run({ stocks, fetchDaily }).promise;
    expect(first.missing).toEqual(['OPENAI', 'TINY']);
    expect(cachedTickers(dir)).not.toContain('TINY');

    const again = run({ stocks, now: new Date('2026-12-20T00:00:00Z') });
    await again.promise;
    expect(again.fetchDaily.mock.calls.map((c) => c[0])).not.toContain(
      'OPENAI',
    );

    const later = run({ stocks, now: new Date('2027-01-15T00:00:00Z') });
    await later.promise;
    expect(later.fetchDaily.mock.calls.map((c) => c[0])).toEqual(
      expect.arrayContaining(['OPENAI', 'TINY']),
    );
  });

  it('logs other failures by ticker and carries on', async () => {
    const { promise, log } = run({
      stocks: [stock('XOM', 1)],
      fetchDaily: (ticker) =>
        ticker === 'SPY'
          ? Promise.reject(new TiingoRequestError(500))
          : Promise.resolve(bars()),
    });
    const result = await promise;

    expect(result.failed).toEqual(['SPY']);
    expect(result.fetched).toContain('XOM');
    expect(log).toHaveBeenCalledWith('History fetch failed', {
      ticker: 'SPY',
      error: 'TiingoRequestError: Tiingo request failed with 500',
    });
  });

  it("keeps Oren's spelling and replaces a file saved under Tiingo's", async () => {
    writeFileSync(
      join(dir, 'tiingo-BRK-B-1998-01-01-2026-11-01.json'),
      JSON.stringify({ savedAt: '2026-11-01', value: bars() }),
    );
    const { promise, fetchDaily } = run({ stocks: [stock('BRK.B', 5)] });
    await promise;

    expect(fetchDaily.mock.calls.map((c) => c[0])).toContain('BRK-B');
    expect(cachedTickers(dir)).toContain('BRK.B');
    expect(cachedTickers(dir)).not.toContain('BRK-B');
    expect(loadAsset('BRK.B', 75, dir).ticker).toBe('BRK.B');
    expect(universe().map((e) => e.ticker)).not.toContain('BRK-B');
  });

  it('never leaves a partial file the loader could pick up', async () => {
    let seen: string[] = [];
    const { promise } = run({
      stocks: [stock('XOM', 1)],
      fetchDaily: () => {
        seen = readdirSync(dir);
        return Promise.resolve(bars());
      },
    });
    await promise;
    expect(readdirSync(dir).filter((f) => f.includes('partial'))).toEqual([]);
    expect(seen.filter((f) => f.includes('partial'))).toEqual([]);
    // A stray partial or temp file does not shadow the saved one.
    writeFileSync(join(dir, 'tiingo-XOM-1998-01-01-2026-12-10.json.tmp'), '{');
    expect(loadAsset('XOM', 75, dir).daily.length).toBeGreaterThan(50);
  });
});

describe('dueTickers', () => {
  const files = new Map([
    ['AAA', ['tiingo-AAA-1998-01-01-2026-12-01.json']],
    ['ZZZ', ['tiingo-ZZZ-1998-01-01-2026-11-01.json']],
    ['QQQ', ['tiingo-QQQ-1998-01-01-2026-12-02.json']],
    ['NEW', []],
  ]);
  const due = (listings: StockListing[]) =>
    dueTickers(listings, files, new Map(), {
      now: NOW,
      maxAgeDays: 7,
      retryMissingDays: 30,
    }).map((s) => s.ticker);

  it('orders benchmarks first, then never-saved, then the stalest file by date', () => {
    expect(
      due([stock('AAA'), stock('ZZZ'), stock('NEW'), { ...BENCHMARKS[0] }]),
    ).toEqual(['QQQ', 'NEW', 'ZZZ', 'AAA']);
  });
});

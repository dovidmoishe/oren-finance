import type {
  StrategyTestResult,
  TestAssetSource,
} from '../../types/strategies';
import type { SessionClose } from '../coingecko/coingecko.client';
import { isNyseTradingDay } from '../paper/market-data';
import { MARKET_SWITCH } from './builtin';
import { defaultLimits } from './limits';
import { StrategySandbox } from './sandbox';
import {
  completedSessions,
  InvalidTestWindowError,
  testWindow,
  runStrategyTest,
  sessionCloseAt,
  warmupSessions,
  type StrategyTestInput,
} from './strategy-test';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-09T12:00:00Z');
const WINDOW = completedSessions(NOW);

/** `n` NYSE sessions before the window, then the window, with closes from `price(i)` (i = 0 at the window's first session). */
function series(price: (i: number) => number, warmup = 300): SessionClose[] {
  const before: number[] = [];
  for (let d = WINDOW[0] - DAY; before.length < warmup; d -= DAY)
    if (isNyseTradingDay(d)) before.unshift(d);
  return [...before, ...WINDOW].map((session, k) => ({
    session,
    close: price(k - before.length),
  }));
}

const source = (asset: string, sessionsBefore = 300): TestAssetSource => ({
  asset,
  source: 'coingecko',
  coingeckoId: 'nasdaq-xstock',
  mint: null,
  sessionsBefore,
});

describe('two-week strategy test', () => {
  let sandbox: StrategySandbox;
  beforeAll(async () => {
    sandbox = await StrategySandbox.create();
  });
  afterAll(() => sandbox.dispose());

  const input = (
    qqq: SessionClose[],
    over: Partial<StrategyTestInput> = {},
  ): StrategyTestInput => ({
    strategy: sandbox.load(MARKET_SWITCH),
    params: { average_days: 20, check: 'daily' },
    assets: ['QQQ'],
    series: { QQQ: qqq },
    index: qqq,
    sessions: WINDOW,
    startingUsd: 10_000,
    limits: defaultLimits(['QQQ'], 10_000),
    sources: [source('QQQ')],
    indexSource: source('QQQ'),
    ...over,
  });

  it('picks the last ten completed NYSE sessions', () => {
    const days = WINDOW.map((s) => new Date(s).toISOString().slice(0, 10));
    expect(days).toHaveLength(10);
    expect(days.at(-1)).toBe('2026-12-08');
    expect(days).not.toContain('2026-11-26'); // Thanksgiving
    expect(days).not.toContain('2026-12-05'); // Saturday
    expect(days[0]).toBe('2026-11-24');
    // The close of Dec 8 is CoinGecko's Dec 9 00:00 UTC point: not counted until an hour later.
    expect(completedSessions(Date.parse('2026-12-09T00:30:00Z')).at(-1)).toBe(
      Date.parse('2026-12-07'),
    );
    // 16:00 in New York, in winter time.
    expect(new Date(sessionCloseAt(WINDOW[0])).toISOString()).toBe(
      '2026-11-24T21:00:00.000Z',
    );
  });

  it('records buys, holds, sells and a skip, each explained from its checks', () => {
    // Above its 20-day average on day 0, a sharp drop on day 4, back up on day 7.
    const qqq = series((i) =>
      i < 0 ? 100 : i < 4 ? 101 + i : i < 7 ? 80 : 120,
    );
    const r = runStrategyTest(input(qqq));
    const kinds = r.days.map((d) => d.plays.map((p) => p.kind).join(','));
    expect(kinds).toEqual([
      'buy',
      'hold',
      'hold',
      'hold',
      'sell',
      'hold',
      'hold',
      'skip',
      'skip',
      'skip',
    ]);
    const buy = r.days[0].plays[0];
    expect(buy).toMatchObject({ asset: 'QQQ', usd: 9999.99, price: 101 });
    expect(buy.explanation).toMatch(
      /^Bought [\d.]+ QQQ for \$10,000\. The strategy targets QQQ at 100%: QQQ above its 20-day average \(101 vs 100\)\./,
    );
    expect(buy.explanation).toContain(
      'It sells if QQQ above its 20-day average stops being true.',
    );
    expect(r.days[1].plays[0].explanation).toMatch(
      /^Held QQQ 100%\. Met: QQQ above its 20-day average \(102 vs [\d.]+\)\./,
    );
    expect(r.days[4].plays[0].explanation).toMatch(/^Sold [\d.]+ QQQ for \$/);
    expect(r.days[5].plays[0].explanation).toMatch(
      /^Stayed in cash\. Not met: QQQ above its 20-day average/,
    );
    expect(r.days[5].plays[0].explanation).toContain(
      'It buys back once QQQ above its 20-day average is met.',
    );
    // The buy back would take trading costs past the default 1% a year budget.
    const skip = r.days[7].plays[0];
    expect(skip.reason).toMatch(/trading costs over the last 12 months/);
    expect(skip.explanation).toMatch(
      /^Skipped buying \$[\d,]+ of QQQ: trading costs/,
    );
    expect(r.fills).toBe(2);
    expect(r.skips).toBe(3);
  });

  it('explains the day after a skipped buy from the holdings, not the skipped targets', () => {
    const qqq = series((i) =>
      i < 0 ? 100 : i < 4 ? 101 + i : i < 7 ? 80 : i === 7 ? 120 : 60,
    );
    const r = runStrategyTest(input(qqq));
    expect(r.days[7].plays[0].kind).toBe('skip');
    const after = r.days[8].plays[0];
    expect(after.kind).toBe('hold');
    expect(after.explanation).toMatch(
      /^Stayed in cash\. Not met: QQQ above its 20-day average/,
    );
    expect(after.explanation).toContain(
      'Since the last session: QQQ above its 20-day average is no longer met.',
    );
    expect(after.explanation).not.toContain('gap');
  });

  it('charges the cost model and marks buy-and-hold the same way', () => {
    const flat = series(() => 100);
    // Flat prices: the switch reads "above" (100 >= 100) and buys on day 0.
    const r = runStrategyTest(input(flat));
    // Buy at half of 75 bps, the 1 bp allowance and a 1 cent fee.
    expect(r.days[0].plays[0].costUsd).toBeCloseTo(
      9999.99 * 0.00375 + 0.0099 * 100 + 0.01,
      0,
    );
    expect(r.costUsd).toBeGreaterThan(37);
    expect(r.costUsd).toBeLessThan(40);
    // Marked at liquidation: the other half of the spread, the allowance and a fee.
    expect(r.endUsd).toBeCloseTo(
      10_000 * (1 - 0.00375) ** 2 * (1 - 0.0001) ** 2,
      0,
    );
    // Holding the same single asset ends at the same value.
    expect(r.buyAndHoldEndUsd).toBeCloseTo(r.endUsd, 0);
    expect(r.days).toHaveLength(10);
    expect(r.window).toEqual({
      from: '2026-11-24',
      to: '2026-12-08',
      sessions: 10,
    });
    expect(r.feeUsd).toBe(0.01);
    expect(r.roundTripBps).toEqual({ QQQ: 75 });
  });

  it('carries the monthly reading as recorded state', () => {
    const qqq = series((i) => (i < 0 ? 100 : i < 4 ? 101 + i : 80));
    const r = runStrategyTest(
      input(qqq, { params: { average_days: 20, check: 'monthly' } }),
    );
    // Read on Nov 24 and kept through November; read again on Dec 1, when QQQ is below.
    const nov = r.days.filter((d) => d.session.startsWith('2026-11'));
    expect(
      nov
        .slice(1)
        .every((d) => d.checks.some((c) => c.id === 'monthly_reading')),
    ).toBe(true);
    const dec1 = r.days.find((d) => d.session === '2026-12-01')!;
    expect(dec1.plays[0].kind).toBe('sell');
    expect(dec1.targets).toEqual({});
  });

  it('warns about short warm-up history and gaps instead of switching sources', () => {
    const short = series((i) => 100 + i, 50).filter(
      (c) => c.session !== WINDOW[3],
    );
    const r = runStrategyTest(
      input(short, {
        params: { average_days: 200 },
        sources: [source('QQQ', 50)],
        indexSource: source('QQQ', 50),
      }),
    );
    expect(r.warnings).toContain(
      'CoinGecko has 50 sessions of QQQ before the test, and these settings read up to 201. Early checks may use a shorter history than the strategy expects.',
    );
    expect(r.warnings).toContain(
      `No close for QQQ on ${new Date(WINDOW[3]).toISOString().slice(0, 10)}; the previous close was used.`,
    );
    expect(r.days[3].closes.QQQ).toBe(r.days[2].closes.QQQ);
  });

  it('reads warm-up needs from day-counting params only', () => {
    const s = sandbox.load(MARKET_SWITCH);
    expect(warmupSessions(s.schema, {})).toBe(201);
    expect(warmupSessions(s.schema, { average_days: 50 })).toBe(51);
  });

  it('records a strategy error as a play and keeps the book', () => {
    const broken = `
const params = {};
function evaluate(ctx, p, state) { throw new Error("boom"); }`;
    const r: StrategyTestResult = runStrategyTest(
      input(
        series(() => 100),
        { strategy: sandbox.load(broken), params: {} },
      ),
    );
    expect(r.days[0].plays[0].kind).toBe('error');
    expect(r.days[0].plays[0].explanation).toMatch(/could not decide/);
    expect(r.endUsd).toBe(10_000);
    expect(r.fills).toBe(0);
  });

  it('splits buy-and-hold equally across several assets', () => {
    const a = series(() => 100);
    const b = series((i) => (i < 0 ? 50 : 50 + 5 * i));
    const r = runStrategyTest(
      input(a, {
        assets: ['QQQ', 'NVDA'],
        series: { QQQ: a, NVDA: b },
        params: { average_days: 20, check: 'daily', asset: 'QQQ' },
        limits: defaultLimits(['QQQ', 'NVDA'], 10_000),
        sources: [source('QQQ'), source('NVDA')],
      }),
    );
    // NVDA's half rises 90% over the window; QQQ's stays flat.
    const growth = r.buyAndHoldEndUsd / r.days[0].buyAndHoldUsd;
    expect(growth).toBeCloseTo(1.45, 1);
  });

  it('stops at a run-level loss limit and holds cash after, as a paper run would', () => {
    // Well above its 20-day average throughout, so the rules keep holding.
    const qqq = series((i) => (i < 0 ? 50 : i === 0 ? 100 : 93));
    const r = runStrategyTest(
      input(qqq, {
        limits: { ...defaultLimits(['QQQ'], 10_000), maxDrawdownPct: 5 },
      }),
    );
    expect(r.days[0].plays.map((p) => p.kind)).toContain('buy');
    const stopDay = r.days[1];
    expect(stopDay.plays.at(-1)).toMatchObject({ kind: 'sell', asset: 'QQQ' });
    expect(stopDay.plays.at(-1)?.explanation).toMatch(
      /^Stopped at a limit: down/,
    );
    expect(r.stop?.session).toBe(stopDay.session);
    for (const d of r.days.slice(2)) {
      expect(d.plays).toHaveLength(1);
      expect(d.plays[0].kind).toBe('hold');
      expect(d.plays[0].explanation).toMatch(/^Stopped at a limit on /);
      expect(d.equityUsd).toBe(stopDay.equityUsd);
    }
    expect(r.endWeights).toEqual({});
    // Without the stop, the same rules would have held QQQ to the end.
    const free = runStrategyTest(input(qqq));
    expect(free.stop).toBeNull();
    expect(Object.keys(free.endWeights)).toEqual(['QQQ']);
  });
});

describe('testWindow', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);

  it('counts presets back from the last completed close', () => {
    expect(testWindow(now, {})).toEqual(completedSessions(now, 10));
    expect(testWindow(now, { period: '3m' })).toHaveLength(63);
    expect(testWindow(now, { period: '1y' })).toHaveLength(252);
    expect(day(testWindow(now, { period: '1m' }).at(-1)!)).toBe('2026-12-09');
  });

  it('takes every trading day between custom dates, ending at the last close', () => {
    const w = testWindow(now, { from: '2026-11-23', to: '2026-12-31' });
    expect(day(w[0])).toBe('2026-11-23');
    expect(day(w.at(-1)!)).toBe('2026-12-09');
    // Thanksgiving (Nov 26) and weekends are skipped.
    expect(w.map(day)).not.toContain('2026-11-26');
    expect(w.map(day)).not.toContain('2026-11-28');
  });

  it('refuses windows it cannot test', () => {
    const bad = (from: string | null, to: string | null) => () =>
      testWindow(now, { from, to });
    expect(bad('2026-12-01', null)).toThrow(
      'Pick both a start and an end date',
    );
    expect(bad('2026-12-08', '2026-12-01')).toThrow(InvalidTestWindowError);
    expect(bad('2026-12-07', '2026-12-09')).toThrow(
      'Pick at least 5 trading days',
    );
    expect(bad('2024-01-02', '2026-12-09')).toThrow('Pick at most a year');
    expect(bad('2026-13-01', '2026-12-09')).toThrow('YYYY-MM-DD');
  });
});

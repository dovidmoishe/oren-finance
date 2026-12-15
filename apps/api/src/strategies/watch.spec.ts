import type { PaperRunBook } from '../../types/strategies';
import { defaultLimits } from './limits';
import {
  IDLE_SESSIONS,
  tradingDaysBetween,
  watchRun,
  type WatchInput,
} from './watch';

// Thursday 2026-12-10, after the close.
const NOW = new Date('2026-12-10T22:00:00Z');
const DAY = 86_400_000;

const book = (over: Partial<PaperRunBook> = {}): PaperRunBook => ({
  cashUsdcRaw: '10000000000',
  positions: {},
  peakUsd: 10_000,
  previousCloseUsd: 10_000,
  markDay: '2026-12-10',
  lastMarkUsd: 10_000,
  lastMarkAt: NOW.toISOString(),
  costs: [],
  startingUsd: 10_000,
  ...over,
});

const input = (
  over: Partial<WatchInput> & { bookOver?: Partial<PaperRunBook> } = {},
): WatchInput => ({
  now: NOW,
  run: {
    holds: [],
    limits: {
      ...defaultLimits(['NVDA']),
      maxDrawdownPct: 20,
      maxDailyLossPct: 8,
    },
    book: book(over.bookOver),
    createdAt: new Date(+NOW - 5 * DAY),
    ...over.run,
  },
  decisions: over.decisions ?? [],
  skips: over.skips ?? [],
});

const kinds = (i: WatchInput) => watchRun(i).map((f) => f.kind);

describe('tradingDaysBetween', () => {
  it('counts NYSE sessions after the start, skipping weekends', () => {
    // Fri 2026-12-04 to Thu 2026-12-10: Mon to Thu.
    expect(tradingDaysBetween(Date.parse('2026-12-04T15:00:00Z'), +NOW)).toBe(
      4,
    );
  });
});

describe('watchRun', () => {
  it('finds nothing on a healthy run', () => {
    expect(watchRun(input())).toEqual([]);
  });

  it('warns at 75% of the drawdown limit, not before or at the stop', () => {
    expect(kinds(input({ bookOver: { lastMarkUsd: 8_600 } }))).toEqual([]);
    const [f] = watchRun(input({ bookOver: { lastMarkUsd: 8_400 } }));
    expect(f.kind).toBe('drawdown_near');
    expect(f.facts).toMatchObject({ fallPct: 16, limitPct: 20 });
    expect(f.note).toContain('Down 16% from its peak of $10,000');
    expect(
      kinds(
        input({ bookOver: { lastMarkUsd: 8_000, previousCloseUsd: 8_000 } }),
      ),
    ).toEqual([]);
  });

  it('warns near the one-day limit and skips it when there is none', () => {
    const near = input({
      bookOver: {
        previousCloseUsd: 10_000,
        lastMarkUsd: 9_350,
        peakUsd: 9_350,
      },
    });
    expect(kinds(near)).toEqual(['daily_loss_near']);
    near.run.limits = { ...near.run.limits, maxDailyLossPct: null };
    expect(kinds(near)).toEqual([]);
  });

  it('flags a limit stop only after a full trading day', () => {
    const hold = (since: string) =>
      input({
        run: {
          holds: [{ kind: 'limit', cause: 'down 20.1% from its peak', since }],
          limits: defaultLimits(['NVDA']),
          book: book(),
          createdAt: new Date(+NOW - 30 * DAY),
        },
      });
    expect(kinds(hold('2026-12-10T15:00:00Z'))).toEqual([]);
    const [f] = watchRun(hold('2026-12-08T15:00:00Z'));
    expect(f.kind).toBe('limit_stop');
    expect(f.facts).toMatchObject({ since: '2026-12-08', tradingDays: 2 });
  });

  it('warns when trading costs reach 80% of the yearly budget', () => {
    // 1% of $10,000 is $100; $85 spent this year, $500 more than a year ago.
    const i = input({
      bookOver: {
        costs: [
          { at: new Date(+NOW - 10 * DAY).toISOString(), usd: 85 },
          { at: new Date(+NOW - 400 * DAY).toISOString(), usd: 500 },
        ],
      },
    });
    i.run.limits = { ...i.run.limits, maxCostPctPerYear: 1 };
    const [f] = watchRun(i);
    expect(f.kind).toBe('costs_near');
    expect(f.facts).toMatchObject({ costsUsd: 85, budgetUsd: 100 });
  });

  it('asks about a run that has sat in cash, naming the check that keeps it out', () => {
    const cash = (n: number) =>
      Array.from({ length: n }, (_, k) => ({
        at: new Date(+NOW - k * DAY),
        targets: {},
        checks: [
          {
            id: 'above',
            label: 'NVDA above its 80-day average',
            value: 170.5,
            threshold: 176.9,
            pass: false,
          },
        ],
      }));
    const old = { createdAt: new Date(+NOW - 40 * DAY) };
    const make = (decisions: WatchInput['decisions']) =>
      input({
        decisions,
        run: {
          holds: [],
          limits: defaultLimits(['NVDA']),
          book: book(),
          ...old,
        },
      });
    expect(kinds(make(cash(IDLE_SESSIONS - 1)))).toEqual([]);
    const [f] = watchRun(make(cash(IDLE_SESSIONS)));
    expect(f.kind).toBe('idle_cash');
    expect(f.note).toBe(
      'In cash for 15 trading days: NVDA above its 80-day average (170.5 vs 176.9) is not met. It buys once it is.',
    );
    // A day invested breaks the streak.
    const broken = cash(IDLE_SESSIONS);
    broken[3] = { ...broken[3], targets: { NVDA: 1 } };
    expect(kinds(make(broken))).toEqual([]);
  });

  it('does not call a new run idle', () => {
    const decisions = Array.from({ length: 20 }, (_, k) => ({
      at: new Date(+NOW - k * DAY),
      targets: {},
      checks: [],
    }));
    expect(kinds(input({ decisions }))).toEqual([]);
  });

  it('flags buys skipped again and again by one limit', () => {
    const skip = (daysAgo: number, rule: string | null = 'maxOrderUsd') => ({
      at: new Date(+NOW - daysAgo * DAY),
      rule,
    });
    expect(kinds(input({ skips: [skip(0), skip(1), skip(2, null)] }))).toEqual(
      [],
    );
    const [f] = watchRun(input({ skips: [skip(0), skip(1), skip(2)] }));
    expect(f.kind).toBe('skips_repeat');
    expect(f.facts).toMatchObject({
      rule: 'maxOrderUsd',
      skipped: 3,
      limit: 'Largest single buy',
    });
    // Skips older than the window do not count.
    expect(kinds(input({ skips: [skip(0), skip(1), skip(30)] }))).toEqual([]);
  });
});

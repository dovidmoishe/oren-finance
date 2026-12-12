import type { StrategyTestResult, TestDay } from '../../types/strategies';
import {
  backtestBehaviour,
  driftFinding,
  retestBehaviour,
  type Behaviour,
} from './drift';

const then: Behaviour = {
  changesPerYear: 1.2,
  investedPct: 85,
  costPctPerYear: 0.5,
  maxDrawdownPct: 28.7,
};
const ctx = {
  testId: 't1',
  from: '2026-11-10',
  to: '2026-12-09',
  sessions: 21,
};

const day = (i: number, invested: boolean, equityUsd = 10_000): TestDay => ({
  session: `2026-11-${String(10 + i).padStart(2, '0')}`,
  at: '',
  closes: {},
  targets: invested ? { QQQ: 1 } : {},
  checks: [],
  plays: [],
  equityUsd,
  cashUsd: invested ? 0 : equityUsd,
  buyAndHoldUsd: equityUsd,
});

const result = (days: TestDay[], costUsd = 0): StrategyTestResult =>
  ({ days, startingUsd: 10_000, costUsd }) as unknown as StrategyTestResult; // only the fields retestBehaviour reads

describe('retestBehaviour', () => {
  it('counts holding changes, days invested, costs a year and the worst fall', () => {
    const days = [
      day(0, true),
      day(1, false, 9_500),
      day(2, true, 9_000),
      day(3, true, 9_900),
    ];
    const b = retestBehaviour(result(days, 10))!;
    expect(b.changesPerYear).toBeCloseTo(2 / (4 / 252));
    expect(b.investedPct).toBe(75);
    expect(b.maxDrawdownPct).toBeCloseTo(10);
    expect(b.costPctPerYear).toBeCloseTo(0.1 / (4 / 252));
  });
});

describe('retestBehaviour change rule', () => {
  it('counts only moves the backtest counts: over 2 points of weight', () => {
    const nudged = (i: number) => ({
      ...day(i, true),
      targets: { QQQ: 0.9 + (i % 2) * 0.01 },
    });
    const b = retestBehaviour(result([0, 1, 2, 3].map(nudged)))!;
    expect(b.changesPerYear).toBe(0);
  });
});

describe('driftFinding', () => {
  it('says nothing when the month looks like the backtest', () => {
    expect(
      driftFinding(
        {
          changesPerYear: 12,
          investedPct: 90,
          costPctPerYear: 0.6,
          maxDrawdownPct: 6,
        },
        then,
        ctx,
      ),
    ).toBeNull();
  });

  it('flags trading far more often, with both sides in the facts', () => {
    // 4 changes in 21 sessions is 48 a year.
    const f = driftFinding(
      {
        changesPerYear: 48,
        investedPct: 80,
        costPctPerYear: 0.4,
        maxDrawdownPct: 5,
      },
      then,
      ctx,
    )!;
    expect(f.kind).toBe('drift');
    expect(f.facts).toMatchObject({
      changes: 4,
      backtestChangesPerMonth: 0.1,
      testId: 't1',
    });
    expect(f.note).toContain(
      'it changed its holdings 4 times, against about 0.1 a month in its backtest',
    );
  });

  it('flags a different share of time invested and a deeper fall', () => {
    const f = driftFinding(
      {
        changesPerYear: 0,
        investedPct: 10,
        costPctPerYear: 1.5,
        maxDrawdownPct: 31,
      },
      then,
      ctx,
    )!;
    expect(f.note).toContain('held a position on 10% of days, against 85%');
    expect(f.note).toContain('held a position on 10% of days');
    expect(f.note).toContain(
      'fell 31% from a peak, more than the 28.7% worst fall',
    );
  });

  it('needs a few changes before calling the trading different', () => {
    expect(
      driftFinding(
        {
          changesPerYear: 24,
          investedPct: 85,
          costPctPerYear: 0.5,
          maxDrawdownPct: 1,
        },
        then,
        ctx,
      ),
    ).toBeNull();
  });
});

describe('backtestBehaviour', () => {
  it('reads the most recent period and is null without one', () => {
    expect(backtestBehaviour(null)).toBeNull();
    const report = {
      costPctPerYear: 0.5,
      periods: [
        {
          label: 'old',
          strategy: { changesPerYear: 9, investedPct: 1, maxDrawdownPct: 1 },
        },
        {
          label: '2017–now',
          strategy: {
            changesPerYear: 1.2,
            investedPct: 85,
            maxDrawdownPct: 28.7,
          },
        },
      ],
    } as never; // only periods and costPctPerYear are read
    expect(backtestBehaviour(report)).toEqual(then);
  });
});

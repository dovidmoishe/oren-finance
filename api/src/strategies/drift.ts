import type { GateReport, StrategyTestResult } from '../../types/strategies';
import type { Finding } from './watch';

/**
 * The Re-tester's comparison (docs/strategy-templates.md, section 10): a
 * month of fresh prices against how the strategy behaved in the backtest the
 * user approved. Pure. It compares behaviour only (how often it trades, how
 * much of the time it is invested, its worst fall), never returns. Trading
 * costs are left out: the test charges a fixed spread, so they only follow
 * how often it trades, and a one-month test always pays its first entry. One month is noisy, so each rule flags only a large gap.
 */

/** Trading sessions in a year, to put one month on the backtest's yearly rates. */
const SESSIONS_A_YEAR = 252;
/** Holding changes a year at least this many times the backtest's rate, and at least `MIN_CHANGES`. */
export const TRADING_FACTOR = 3;
export const MIN_CHANGES = 3;
/** Points between the share of days invested now and in the backtest. */
export const INVESTED_GAP_POINTS = 50;

export interface Behaviour {
  /** Times the targets changed, per year. */
  changesPerYear: number;
  /** Share of days with a position, in percent. */
  investedPct: number;
  /** Trading costs a year, as a share of the money, in percent. */
  costPctPerYear: number | null;
  /** Worst fall from a peak, in percent. */
  maxDrawdownPct: number;
}

const round = (v: number, digits = 1) => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};

const sameTargets = (a: Record<string, number>, b: Record<string, number>) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) < 0.005);
};

/** How the strategy behaved over the retest. Null when the test had no sessions. */
export function retestBehaviour(r: StrategyTestResult): Behaviour | null {
  const days = r.days;
  if (!days.length) return null;
  let changes = 0;
  for (let i = 1; i < days.length; i++)
    if (!sameTargets(days[i].targets, days[i - 1].targets)) changes++;
  const invested = days.filter((d) =>
    Object.values(d.targets).some((w) => w > 0),
  ).length;
  let peak = r.startingUsd;
  let worst = 0;
  for (const d of days) {
    peak = Math.max(peak, d.equityUsd);
    if (peak > 0) worst = Math.max(worst, (100 * (peak - d.equityUsd)) / peak);
  }
  const yearShare = days.length / SESSIONS_A_YEAR;
  return {
    changesPerYear: changes / yearShare,
    investedPct: (100 * invested) / days.length,
    costPctPerYear:
      r.startingUsd > 0 ? (100 * r.costUsd) / r.startingUsd / yearShare : null,
    maxDrawdownPct: worst,
  };
}

/** How the strategy behaved in its backtest's most recent period. Null without a usable report. */
export function backtestBehaviour(report: GateReport | null): Behaviour | null {
  const latest = report?.periods.at(-1)?.strategy;
  if (!latest || latest.changesPerYear === undefined) return null;
  return {
    changesPerYear: latest.changesPerYear,
    investedPct: latest.investedPct,
    costPctPerYear: report?.costPctPerYear ?? null,
    maxDrawdownPct: latest.maxDrawdownPct,
  };
}

/**
 * A `drift` finding when the month's behaviour is far from the backtest's,
 * with both sides in its facts; null when it still behaves the same.
 */
export function driftFinding(
  now: Behaviour,
  then: Behaviour,
  context: { testId: string; from: string; to: string; sessions: number },
): Finding | null {
  const reasons: string[] = [];
  const changes = Math.round(
    (now.changesPerYear * context.sessions) / SESSIONS_A_YEAR,
  );
  const perMonthThen = round(then.changesPerYear / 12);
  if (
    changes >= MIN_CHANGES &&
    now.changesPerYear >= TRADING_FACTOR * then.changesPerYear
  )
    reasons.push(
      `it changed its holdings ${changes} times, against about ${perMonthThen} a month in its backtest`,
    );
  const investedNow = Math.round(now.investedPct);
  const investedThen = Math.round(then.investedPct);
  if (Math.abs(investedNow - investedThen) >= INVESTED_GAP_POINTS)
    reasons.push(
      `it held a position on ${investedNow}% of days, against ${investedThen}% in its backtest`,
    );
  const fallNow = round(now.maxDrawdownPct);
  const fallThen = round(then.maxDrawdownPct);
  if (fallNow > fallThen)
    reasons.push(
      `it fell ${fallNow}% from a peak, more than the ${fallThen}% worst fall in its backtest`,
    );
  if (!reasons.length) return null;
  return {
    kind: 'drift',
    facts: {
      testId: context.testId,
      from: context.from,
      to: context.to,
      changes,
      backtestChangesPerMonth: perMonthThen,
      investedPct: investedNow,
      backtestInvestedPct: investedThen,
      worstFallPct: fallNow,
      backtestWorstFallPct: fallThen,
    },
    note: `On the last month of prices (${context.from} to ${context.to}) ${reasons.join('; ')}. It no longer behaves the way it did when you approved it.`,
  };
}

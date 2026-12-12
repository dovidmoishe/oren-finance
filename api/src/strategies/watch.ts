import type { Check, PaperRunBook, RunHold } from '../../types/strategies';
import type { FindingFacts, FindingKind } from '../../types/strategy-watch';
import { isNyseTradingDay } from '../paper/market-data';
import { checkLine, usd } from './explain';
import { LIMIT_LABELS, type RunLimits } from './limits';

/**
 * The Watcher's checks (docs/strategy-templates.md, section 10): plain
 * functions over what a run has recorded, so each finding can be tested
 * without a database or a model. Each returns the facts it was raised on and
 * a template note built from them; the agent may rewrite the note, using only
 * these facts.
 */

/** Share of a stop limit that raises a warning. */
export const NEAR_LIMIT = 0.75;
/** Share of the yearly cost budget that raises a warning. */
export const NEAR_BUDGET = 0.8;
/** Trading days all in cash before the Watcher asks whether the rules still fit. */
export const IDLE_SESSIONS = 15;
/** Buys skipped by one limit, within `SKIP_WINDOW_SESSIONS`, that raise a finding. */
export const SKIPS_TO_FLAG = 3;
export const SKIP_WINDOW_SESSIONS = 10;

const DAY = 86_400_000;
const YEAR = 365 * DAY;

export interface WatchRun {
  holds: RunHold[];
  limits: RunLimits;
  book: PaperRunBook | null;
  createdAt: Date;
}

export interface WatchDecision {
  at: Date;
  targets: Record<string, number>;
  checks: Check[];
}

export interface WatchSkip {
  at: Date;
  /** The limit that blocked the buy; null when it was not a limit. */
  rule: string | null;
}

export interface WatchInput {
  now: Date;
  run: WatchRun;
  /** Newest first. */
  decisions: WatchDecision[];
  /** Skipped buys, newest first. */
  skips: WatchSkip[];
}

export interface Finding {
  kind: FindingKind;
  facts: FindingFacts;
  note: string;
}

const round = (v: number, digits = 1) => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * NYSE trading days after `fromMs` up to and including `toMs`, by UTC date
 * (the same calendar the daily closes use).
 */
export function tradingDaysBetween(fromMs: number, toMs: number): number {
  let count = 0;
  const start = Date.UTC(
    new Date(fromMs).getUTCFullYear(),
    new Date(fromMs).getUTCMonth(),
    new Date(fromMs).getUTCDate(),
  );
  for (let day = start + DAY; day <= toMs; day += DAY)
    if (isNyseTradingDay(day)) count++;
  return count;
}

export function limitStop(input: WatchInput): Finding | null {
  const hold = input.run.holds.find((h) => h.kind === 'limit');
  if (!hold) return null;
  const since = Date.parse(hold.since);
  const days = tradingDaysBetween(since, +input.now);
  if (days < 1) return null;
  return {
    kind: 'limit_stop',
    facts: { cause: hold.cause, since: isoDay(since), tradingDays: days },
    note: `Stopped at a limit since ${isoDay(since)}: ${hold.cause}. It holds cash until you approve new limits or end the run.`,
  };
}

export function drawdownNear(input: WatchInput): Finding | null {
  const { book, limits, holds } = input.run;
  if (!book?.lastMarkUsd || book.peakUsd <= 0) return null;
  if (holds.some((h) => h.kind === 'limit')) return null;
  const fall = (100 * (book.peakUsd - book.lastMarkUsd)) / book.peakUsd;
  if (
    fall < NEAR_LIMIT * limits.maxDrawdownPct ||
    fall >= limits.maxDrawdownPct
  )
    return null;
  const fallPct = round(fall);
  return {
    kind: 'drawdown_near',
    facts: {
      fallPct,
      limitPct: limits.maxDrawdownPct,
      peakUsd: round(book.peakUsd, 2),
      valueUsd: round(book.lastMarkUsd, 2),
    },
    note: `Down ${fallPct}% from its peak of ${usd(book.peakUsd)}. Your limit stops the run and sells everything at a ${limits.maxDrawdownPct}% fall.`,
  };
}

export function dailyLossNear(input: WatchInput): Finding | null {
  const { book, limits, holds } = input.run;
  const limit = limits.maxDailyLossPct;
  if (limit === null || !book?.lastMarkUsd || !book.previousCloseUsd)
    return null;
  if (holds.some((h) => h.kind === 'limit')) return null;
  const fall =
    (100 * (book.previousCloseUsd - book.lastMarkUsd)) / book.previousCloseUsd;
  if (fall < NEAR_LIMIT * limit || fall >= limit) return null;
  const fallPct = round(fall);
  return {
    kind: 'daily_loss_near',
    facts: { fallPct, limitPct: limit },
    note: `Down ${fallPct}% since the last close. Your one-day limit stops the run and sells everything at ${limit}%.`,
  };
}

export function costsNear(input: WatchInput): Finding | null {
  const { book, limits } = input.run;
  if (!book?.lastMarkUsd) return null;
  const spent = book.costs
    .filter((c) => +input.now - Date.parse(c.at) < YEAR)
    .reduce((s, c) => s + c.usd, 0);
  const budget = (limits.maxCostPctPerYear / 100) * book.lastMarkUsd;
  if (budget <= 0 || spent < NEAR_BUDGET * budget) return null;
  return {
    kind: 'costs_near',
    facts: {
      costsUsd: round(spent, 2),
      budgetUsd: round(budget, 2),
      budgetPct: limits.maxCostPctPerYear,
    },
    note: `Trading costs over the last 12 months are ${usd(spent)} of your ${usd(budget)} budget (${limits.maxCostPctPerYear}% of the money). Buys are skipped once it is used up.`,
  };
}

export function idleCash(input: WatchInput): Finding | null {
  const { book, createdAt } = input.run;
  if (!book || Object.keys(book.positions).length) return null;
  if (tradingDaysBetween(+createdAt, +input.now) < IDLE_SESSIONS) return null;
  let days = 0;
  for (const d of input.decisions) {
    if (Object.values(d.targets).some((w) => w > 0)) break;
    days++;
  }
  if (days < IDLE_SESSIONS) return null;
  const latest = input.decisions[0];
  const blocking = latest.checks.find((c) => !c.pass);
  return {
    kind: 'idle_cash',
    facts: {
      tradingDays: days,
      check: blocking?.label ?? null,
      value: blocking?.value ?? null,
      threshold: blocking?.threshold ?? null,
    },
    note: blocking
      ? `In cash for ${days} trading days: ${checkLine(blocking)} is not met. It buys once it is.`
      : `In cash for ${days} trading days: its rules have not asked for any position.`,
  };
}

export function skipsRepeat(input: WatchInput): Finding | null {
  const counts = new Map<string, number>();
  for (const s of input.skips) {
    if (!s.rule) continue;
    if (tradingDaysBetween(+s.at, +input.now) >= SKIP_WINDOW_SESSIONS) break;
    counts.set(s.rule, (counts.get(s.rule) ?? 0) + 1);
  }
  const [rule, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (!rule || count < SKIPS_TO_FLAG) return null;
  const label =
    LIMIT_LABELS[rule as keyof typeof LIMIT_LABELS] ?? 'one of your limits';
  return {
    kind: 'skips_repeat',
    facts: {
      rule,
      limit: label,
      skipped: count,
      windowDays: SKIP_WINDOW_SESSIONS,
    },
    note: `${count} buys were skipped in the last ${SKIP_WINDOW_SESSIONS} trading days by one limit: ${label.toLowerCase()}.`,
  };
}

const CHECKS = [
  limitStop,
  drawdownNear,
  dailyLossNear,
  costsNear,
  idleCash,
  skipsRepeat,
];

/** Every finding that holds for the run now, most serious first. */
export function watchRun(input: WatchInput): Finding[] {
  return CHECKS.map((check) => check(input)).filter(
    (f): f is Finding => f !== null,
  );
}

/**
 * Which sessions a strategy test replays: a preset counted back from the
 * last completed close, or custom dates. Pure; the replay itself is in
 * `strategy-test.ts`.
 */
import type { TestPeriods } from '../../types/strategies';
import { isNyseTradingDay } from '../paper/market-data';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Sessions in the default test window: about two weeks. */
export const TEST_SESSIONS = 10;

/**
 * Preset windows. The API serves this list with the strategies so the web
 * app builds its picker from it rather than keeping its own copy.
 */
export const TEST_PERIODS = {
  '2w': { unit: 'week', count: 2, sessions: 10 },
  '1m': { unit: 'month', count: 1, sessions: 21 },
  '3m': { unit: 'month', count: 3, sessions: 63 },
  '6m': { unit: 'month', count: 6, sessions: 126 },
  '1y': { unit: 'year', count: 1, sessions: 252 },
} as const;
export type TestPeriod = keyof typeof TEST_PERIODS;
export const DEFAULT_TEST_PERIOD: TestPeriod = '2w';

/** Bounds of a custom window, in trading sessions. */
export const MIN_TEST_SESSIONS = 5;
export const MAX_TEST_SESSIONS = TEST_PERIODS['1y'].sessions;

/** The periods and custom bounds as the web app receives them. */
export const testPeriodOptions = (): TestPeriods => ({
  periods: Object.entries(TEST_PERIODS).map(([id, p]) => ({ id, ...p })),
  defaultPeriod: DEFAULT_TEST_PERIOD,
  customSessions: { min: MIN_TEST_SESSIONS, max: MAX_TEST_SESSIONS },
});

/** A window the user picked that cannot be tested; the message is safe to show. */
export class InvalidTestWindowError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidTestWindowError';
  }
}

/**
 * The last `count` NYSE sessions whose daily close is published by `now`:
 * CoinGecko's close for session D is its 00:00 UTC point on D+1, so a
 * session counts once that point is an hour old.
 */
export function completedSessions(
  now: number,
  count = TEST_SESSIONS,
): number[] {
  const out: number[] = [];
  let day = Math.floor(now / DAY) * DAY;
  while (out.length < count) {
    if (isNyseTradingDay(day) && day + DAY + HOUR <= now) out.unshift(day);
    day -= DAY;
  }
  return out;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day as 00:00 UTC; 2026-02-30 is refused, not moved to March 2. */
function parseDay(v: string, what: string): number {
  const t = DATE.test(v) ? Date.parse(`${v}T00:00:00Z`) : NaN;
  if (!Number.isFinite(t) || iso(t) !== v)
    throw new InvalidTestWindowError(
      `The ${what} date must be a real date (YYYY-MM-DD)`,
    );
  return t;
}

export interface TestWindowChoice {
  period?: TestPeriod | null;
  from?: string | null;
  to?: string | null;
}

/**
 * The sessions a test replays: a preset counted back from the last completed
 * close, or every completed session from `from` to `to`. An end date past
 * the last completed close is moved back to it.
 */
export function testWindow(now: number, choice: TestWindowChoice): number[] {
  if (!choice.from && !choice.to)
    return completedSessions(
      now,
      TEST_PERIODS[choice.period ?? DEFAULT_TEST_PERIOD].sessions,
    );
  if (!choice.from || !choice.to)
    throw new InvalidTestWindowError('Pick both a start and an end date');
  const from = parseDay(choice.from, 'start');
  const latest = completedSessions(now, 1)[0];
  const to = Math.min(parseDay(choice.to, 'end'), latest);
  if (from > to)
    throw new InvalidTestWindowError(
      `Pick a start date on or before ${iso(to)}`,
    );
  const sessions: number[] = [];
  for (let day = from; day <= to; day += DAY) {
    if (isNyseTradingDay(day)) sessions.push(day);
    if (sessions.length > MAX_TEST_SESSIONS)
      throw new InvalidTestWindowError(
        `Pick at most a year (${MAX_TEST_SESSIONS} trading days)`,
      );
  }
  if (sessions.length < MIN_TEST_SESSIONS)
    throw new InvalidTestWindowError(
      `Pick at least ${MIN_TEST_SESSIONS} trading days`,
    );
  return sessions;
}

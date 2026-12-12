/**
 * The "Try on history" loading screen's steps and day ticker. The server does not report
 * progress, so the steps advance on a timer as an honest outline of what it does; the last
 * one waits for the result and only the result marks everything done. Pure, so it tests alone.
 */

export type ProgressStepState = 'done' | 'active' | 'waiting'

export interface ProgressStep {
  label: string
  state: ProgressStepState
}

/** What a try does, in order, with when each step starts showing (ms after the screen opens). */
export const TEST_STEPS = [
  { label: 'Fetching prices', startsAt: 0 },
  { label: 'Replaying each market day', startsAt: 1_400 },
  { label: 'Comparing with buying and holding', startsAt: 3_400 },
  { label: 'Writing the summary', startsAt: 5_200 },
] as const

/**
 * The steps at `elapsedMs`. Every step before the current one is done; the last step stays
 * active however long the server takes, and all of them read done only once `finished`.
 */
export function testSteps(elapsedMs: number, finished: boolean): ProgressStep[] {
  if (finished) return TEST_STEPS.map((s) => ({ label: s.label, state: 'done' }))
  const current = TEST_STEPS.reduce((at, s, i) => (elapsedMs >= s.startsAt ? i : at), 0)
  return TEST_STEPS.map((s, i) => ({
    label: s.label,
    state: i < current ? 'done' : i === current ? 'active' : 'waiting',
  }))
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86_400_000

/**
 * Weekdays from `from` to `to` (YYYY-MM-DD), for the day ticker that sweeps the window. Read in
 * UTC so no day shifts. Holidays are not removed: the ticker illustrates the replay, it does not
 * report it. Empty when either date is missing or out of order.
 */
export function weekdaysBetween(from: string | null | undefined, to: string | null | undefined): string[] {
  if (!from || !to || !DATE.test(from) || !DATE.test(to) || from > to) return []
  const out: string[] = []
  for (let t = Date.parse(`${from}T12:00:00Z`); t <= Date.parse(`${to}T12:00:00Z`); t += DAY_MS) {
    const weekday = new Date(t).getUTCDay()
    if (weekday !== 0 && weekday !== 6) out.push(new Date(t).toISOString().slice(0, 10))
  }
  return out
}

/**
 * Points of the drawn line: a soft, made-up wave with no trend up or down, so it never hints
 * at a result. `phase` shifts it for a second line. x and y run 0 to 1, y downwards.
 */
export function sketchLine(count: number, phase = 0): { x: number; y: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const x = count > 1 ? i / (count - 1) : 0
    const wave =
      0.2 * Math.sin(2 * Math.PI * (x * 1.15 + 0.07 + phase)) +
      0.08 * Math.sin(2 * Math.PI * (x * 3.3 + 0.21 + phase * 2)) +
      0.035 * Math.sin(2 * Math.PI * (x * 7.1 + phase * 3))
    return { x, y: 0.5 - wave }
  })
}

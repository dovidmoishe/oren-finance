/**
 * Choosing the window a strategy test replays: the presets the API serves, or
 * two custom dates. Pure, so the picker only renders.
 */
import type { TestPeriodOption } from '@/types/strategies'

/** The picker's own choice for custom dates; never sent as a period. */
export const CUSTOM_PERIOD = 'custom'

export interface TestWindow {
  period: string
  from: string
  to: string
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * The request fields for a window. No period means the server's default; custom dates need a
 * start on or before the end (the server checks again). Null when custom dates are incomplete.
 */
export function testWindowBody(w: TestWindow): { period?: string } | { from: string; to: string } | null {
  if (!w.period) return {}
  if (w.period !== CUSTOM_PERIOD) return { period: w.period }
  return DATE.test(w.from) && DATE.test(w.to) && w.from <= w.to ? { from: w.from, to: w.to } : null
}

const UNIT_SHORT: Record<TestPeriodOption['unit'], string> = { week: 'W', month: 'M', year: 'Y' }
const UNIT_LONG: Record<TestPeriodOption['unit'], string> = { week: 'week', month: 'month', year: 'year' }

/** "2W", "3M", "1Y" for the chips. */
export const periodChip = (p: TestPeriodOption) => `${p.count}${UNIT_SHORT[p.unit]}`

/** "the last 2 weeks", "the last year" for the button. */
export const periodPhrase = (p: TestPeriodOption) =>
  p.count === 1 ? `the last ${UNIT_LONG[p.unit]}` : `the last ${p.count} ${UNIT_LONG[p.unit]}s`

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Mar 4, 2026" from YYYY-MM-DD, read as a calendar day (no time zone shift). */
export function dayLabel(iso: string) {
  if (!DATE.test(iso)) return '—'
  const [y, m, d] = iso.split('-').map(Number)
  return `${MONTHS[m - 1]} ${d}, ${y}`
}

/** "Nov 24 – Dec 5, 2026", or with both years when they differ. */
export function rangeLabel(from: string | null | undefined, to: string | null | undefined) {
  if (!from || !to || !DATE.test(from) || !DATE.test(to)) return null
  const [fy] = from.split('-')
  const [ty] = to.split('-')
  const start = dayLabel(from)
  return `${fy === ty ? start.slice(0, start.lastIndexOf(',')) : start} – ${dayLabel(to)}`
}

export const monthName = (year: number, month: number) => `${MONTHS[month]} ${year}`

const pad = (n: number) => String(n).padStart(2, '0')
export const isoDay = (year: number, month: number, day: number) => `${year}-${pad(month + 1)}-${pad(day)}`

/** A month as calendar weeks, Sunday first, with null padding. `month` is 0–11. */
export function monthGrid(year: number, month: number): (string | null)[][] {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay()
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  const cells: (string | null)[] = [
    ...Array<null>(first).fill(null),
    ...Array.from({ length: days }, (_, i) => isoDay(year, month, i + 1)),
  ]
  while (cells.length % 7) cells.push(null)
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7))
}

/** The month `delta` months away, as { year, month }. */
export function shiftMonth(year: number, month: number, delta: number) {
  const t = new Date(Date.UTC(year, month + delta, 1))
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() }
}

/** Whether a day can be picked: on or after `min` and on or before `max` (both optional). */
export const dayAllowed = (iso: string, min?: string, max?: string) => (!min || iso >= min) && (!max || iso <= max)

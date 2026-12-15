import { describe, expect, it } from '@jest/globals'
import {
  CUSTOM_PERIOD,
  dayAllowed,
  dayLabel,
  monthGrid,
  periodChip,
  periodPhrase,
  rangeLabel,
  shiftMonth,
  testWindowBody,
} from '../test-window'

describe('testWindowBody', () => {
  it('sends a preset as its id and nothing for the server default', () => {
    expect(testWindowBody({ period: '3m', from: '', to: '' })).toEqual({ period: '3m' })
    expect(testWindowBody({ period: '', from: '', to: '' })).toEqual({})
  })

  it('sends custom dates only when both are set and in order', () => {
    expect(testWindowBody({ period: CUSTOM_PERIOD, from: '2026-03-02', to: '2026-04-30' })).toEqual({
      from: '2026-03-02',
      to: '2026-04-30',
    })
    expect(testWindowBody({ period: CUSTOM_PERIOD, from: '2026-03-02', to: '' })).toBeNull()
    expect(testWindowBody({ period: CUSTOM_PERIOD, from: '2026-05-01', to: '2026-04-30' })).toBeNull()
  })
})

describe('labels', () => {
  it('names presets short for chips and in words for the button', () => {
    expect(periodChip({ id: '2w', unit: 'week', count: 2, sessions: 10 })).toBe('2W')
    expect(periodPhrase({ id: '2w', unit: 'week', count: 2, sessions: 10 })).toBe('the last 2 weeks')
    expect(periodPhrase({ id: '1y', unit: 'year', count: 1, sessions: 252 })).toBe('the last year')
  })

  it('reads dates as calendar days and shortens a range within one year', () => {
    expect(dayLabel('2026-03-04')).toBe('Mar 4, 2026')
    expect(rangeLabel('2026-11-24', '2026-12-05')).toBe('Nov 24 – Dec 5, 2026')
    expect(rangeLabel('2025-12-29', '2026-01-09')).toBe('Dec 29, 2025 – Jan 9, 2026')
    expect(rangeLabel(null, '2026-01-09')).toBeNull()
  })
})

describe('calendar', () => {
  it('lays a month out in Sunday-first weeks', () => {
    // December 2026 starts on a Tuesday and has 31 days.
    const weeks = monthGrid(2026, 11)
    expect(weeks[0]).toEqual([null, null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'])
    expect(weeks.flat().filter(Boolean)).toHaveLength(31)
    expect(weeks.every((w) => w.length === 7)).toBe(true)
  })

  it('steps across years and keeps days inside the allowed range', () => {
    expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, month: 0 })
    expect(shiftMonth(2026, 0, -1)).toEqual({ year: 2025, month: 11 })
    expect(dayAllowed('2026-12-10', '2026-12-01', '2026-12-10')).toBe(true)
    expect(dayAllowed('2026-12-11', undefined, '2026-12-10')).toBe(false)
  })
})

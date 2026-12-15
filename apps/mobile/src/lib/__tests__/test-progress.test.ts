import { describe, expect, it } from '@jest/globals'
import { TEST_STEPS, sketchLine, testSteps, weekdaysBetween } from '../test-progress'

const states = (elapsed: number, finished = false) => testSteps(elapsed, finished).map((s) => s.state)

describe('testSteps', () => {
  // Catches the steps skipping ahead, going back, or more than one showing as active.
  it('advances one step at a time on the timer', () => {
    expect(states(0)).toEqual(['active', 'waiting', 'waiting', 'waiting'])
    expect(states(TEST_STEPS[1].startsAt)).toEqual(['done', 'active', 'waiting', 'waiting'])
    expect(states(TEST_STEPS[2].startsAt + 10)).toEqual(['done', 'done', 'active', 'waiting'])
  })

  // Catches the screen claiming the try is finished before the server's result arrives.
  it('keeps the last step active however long the server takes, and only the result finishes it', () => {
    expect(states(60_000)).toEqual(['done', 'done', 'done', 'active'])
    expect(states(0, true)).toEqual(['done', 'done', 'done', 'done'])
  })
})

describe('weekdaysBetween', () => {
  // Catches weekends in the ticker, a day shifted by the time zone, or the end date left out.
  it('lists the weekdays of the window, both ends included', () => {
    expect(weekdaysBetween('2026-12-04', '2026-12-08')).toEqual(['2026-12-04', '2026-12-07', '2026-12-08'])
  })

  // Catches a crash or a backwards sweep while the server has not fixed the window yet.
  it('is empty for missing or reversed dates', () => {
    expect(weekdaysBetween(null, '2026-12-08')).toEqual([])
    expect(weekdaysBetween('2026-12-08', '2026-12-04')).toEqual([])
  })
})

describe('sketchLine', () => {
  // Catches an illustration that trends up or down, which would read as a result before there is one.
  it('ends about where it starts and stays inside the chart', () => {
    const line = sketchLine(48)
    expect(Math.abs(line[0].y - line[line.length - 1].y)).toBeLessThan(0.12)
    expect(line.every((p) => p.y > 0 && p.y < 1)).toBe(true)
  })
})

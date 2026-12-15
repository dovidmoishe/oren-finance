import { describe, expect, it } from '@jest/globals'
import { barRects, sample } from '../bar-geometry'

describe('bar spark geometry', () => {
  it('samples long series down to the bar count, keeping both ends', () => {
    const values = Array.from({ length: 100 }, (_, i) => i)
    const picked = sample(values, 10)
    expect(picked).toHaveLength(10)
    expect(picked[0]).toBe(0)
    expect(picked[9]).toBe(99)
  })

  it('draws the lowest price as a stub and the highest at full height', () => {
    const rects = barRects([10, 20, 15], 30, 40)
    expect(rects[0].height).toBeCloseTo(8)
    expect(rects[1].height).toBeCloseTo(40)
    expect(rects.every((r) => r.y + r.height === 40)).toBe(true)
  })

  it('right-aligns a short series in fixed slots', () => {
    const rects = barRects([1, 2], 100, 40, 10)
    expect(rects[1].x + rects[1].width / 2).toBeCloseTo(95)
    expect(rects[0].x + rects[0].width / 2).toBeCloseTo(85)
  })
})

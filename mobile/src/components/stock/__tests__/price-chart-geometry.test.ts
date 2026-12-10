import { describe, expect, it } from '@jest/globals'
import type { MarketCandle } from '@/types'
import {
  candleShapes,
  indexAt,
  priceAt,
  priceScale,
  priceTicks,
  timeTickIndexes,
  xAt,
  yAt,
} from '../price-chart-geometry'

const bar = (open: number, high: number, low: number, close: number): MarketCandle => ({
  timestamp: '2026-12-10T15:00:00.000Z',
  open,
  high,
  low,
  close,
})
const bars = [bar(100, 104, 98, 102), bar(102, 103, 95, 96), bar(96, 110, 96, 108)]

describe('priceScale', () => {
  it('spans closes for a line and the full high–low range for candles, with air around them', () => {
    const line = priceScale(bars, 'line')
    expect(line.min).toBeLessThan(96)
    expect(line.max).toBeGreaterThan(108)
    expect(line.max).toBeLessThan(110)
    const candles = priceScale(bars, 'candles')
    expect(candles.min).toBeLessThan(95)
    expect(candles.max).toBeGreaterThan(110)
  })

  it('gives a flat series some height', () => {
    const flat = priceScale([bar(50, 50, 50, 50), bar(50, 50, 50, 50)], 'line')
    expect(flat.max).toBeGreaterThan(flat.min)
  })
})

describe('priceTicks', () => {
  it('picks round levels inside the scale', () => {
    expect(priceTicks({ min: 94.3, max: 111.2 })).toEqual([95, 100, 105, 110])
    expect(priceTicks({ min: 128.4, max: 137 }, 4)).toEqual([130, 132, 134, 136])
  })
})

describe('crosshair mapping', () => {
  it('snaps a finger to the bar under it and reads the price at its height', () => {
    expect(indexAt(0, 3, 300)).toBe(0)
    expect(indexAt(150, 3, 300)).toBe(1)
    expect(indexAt(320, 3, 300)).toBe(2)
    expect(xAt(1, 3, 300)).toBe(150)
    const scale = { min: 100, max: 200 }
    expect(priceAt(0, scale, 200)).toBe(200)
    expect(priceAt(100, scale, 200)).toBe(150)
    // A finger dragged past the plot reads the edge price, not beyond it.
    expect(priceAt(260, scale, 200)).toBe(100)
    expect(yAt(150, scale, 200)).toBe(100)
  })
})

describe('candleShapes', () => {
  it('colors by direction and keeps flat bars visible', () => {
    const shapes = candleShapes([...bars, bar(100, 100, 100, 100)], { min: 90, max: 115 }, { width: 400, height: 250 })
    expect(shapes.map((s) => s.rising)).toEqual([true, false, true, true])
    expect(shapes[3].height).toBe(1)
    expect(shapes[0].wickTop).toBeLessThan(shapes[0].top)
  })
})

describe('timeTickIndexes', () => {
  it('spreads labels across the series away from the edges', () => {
    expect(timeTickIndexes(100)).toEqual([12, 37, 62, 87])
    expect(timeTickIndexes(1)).toEqual([])
  })
})

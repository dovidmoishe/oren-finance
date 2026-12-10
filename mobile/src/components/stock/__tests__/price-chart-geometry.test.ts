import { describe, expect, it } from '@jest/globals'
import type { MarketCandle } from '@/types'
import {
  viewLimit,
  candleShapes,
  fullView,
  indexAt,
  panView,
  priceAt,
  priceScale,
  priceTicks,
  shiftScale,
  stretchScale,
  timeTickIndexes,
  visibleRange,
  xAt,
  yAt,
  zoomView,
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
    const view = fullView(3)
    expect(indexAt(0, view, 300, 3)).toBe(0)
    expect(indexAt(150, view, 300, 3)).toBe(1)
    expect(indexAt(320, view, 300, 3)).toBe(2)
    expect(xAt(1, view, 300)).toBe(150)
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
    const shapes = candleShapes(
      [...bars, bar(100, 100, 100, 100)],
      { min: 90, max: 115 },
      { width: 400, height: 250 },
      fullView(4),
    )
    expect(shapes.map((s) => s.rising)).toEqual([true, false, true, true])
    expect(shapes[3].height).toBe(1)
    expect(shapes[0].wickTop).toBeLessThan(shapes[0].top)
  })
})

describe('timeTickIndexes', () => {
  it('spreads labels across the series away from the edges', () => {
    expect(timeTickIndexes(fullView(100), 100)).toEqual([12, 37, 62, 87])
    expect(timeTickIndexes({ start: 60, count: 20 }, 100)).toEqual([62, 67, 72, 77])
    expect(timeTickIndexes(fullView(1), 1)).toEqual([])
  })
})

describe('viewport', () => {
  it('pans with the finger and stops at either end', () => {
    const view = { start: 40, count: 20 }
    // Dragging right by half the width reveals 10 earlier bars.
    expect(panView(view, 150, 300, 100)).toEqual({ start: 30, count: 20 })
    expect(panView(view, 3000, 300, 100).start).toBe(0)
    expect(panView(view, -3000, 300, 100).start).toBe(80)
  })

  it('zooms around the finger, keeping the bar under it in place', () => {
    const view = fullView(100)
    const zoomed = zoomView(view, 2, 150, 300, 100)
    expect(zoomed.count).toBe(50)
    expect(indexAt(150, zoomed, 300, 100)).toBe(indexAt(150, view, 300, 100))
  })

  it('never zooms in past a few bars or out past the whole series', () => {
    expect(zoomView(fullView(100), 100, 150, 300, 100).count).toBe(8)
    expect(zoomView({ start: 10, count: 20 }, 0.01, 150, 300, 100)).toEqual({ start: 0, count: 100 })
  })

  it('lists the bars that touch the window, one past each edge', () => {
    expect(visibleRange({ start: 10.5, count: 20 }, 100)).toEqual([9, 31])
    expect(visibleRange(fullView(100), 100)).toEqual([0, 99])
  })
})

describe('price axis', () => {
  it('stretches the range around its middle and shifts it with the finger', () => {
    expect(stretchScale({ min: 100, max: 200 }, 2)).toEqual({ min: 50, max: 250 })
    expect(stretchScale({ min: 100, max: 200 }, 0.5)).toEqual({ min: 125, max: 175 })
    expect(shiftScale({ min: 100, max: 200 }, 50, 200)).toEqual({ min: 125, max: 225 })
  })
})

describe('viewLimit', () => {
  it('names the limit a view rests against', () => {
    expect(viewLimit(fullView(100), 100)).toBe('widest')
    expect(viewLimit({ start: 40, count: 8 }, 100)).toBe('closest')
    expect(viewLimit({ start: 0, count: 50 }, 100)).toBe('start')
    expect(viewLimit({ start: 50, count: 50 }, 100)).toBe('end')
    expect(viewLimit({ start: 20, count: 50 }, 100)).toBeNull()
  })

  it('reports the closest zoom when panning stops at an edge', () => {
    const zoomed = zoomView(fullView(100), 100, 0, 300, 100)
    expect(viewLimit(zoomed, 100)).toBe('closest')
  })
})

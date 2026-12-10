import type { ChartRange, MarketCandle } from '@/types'

export type ChartMode = 'line' | 'candles'

/** The drawing area inside the axes, in points. */
export interface Plot {
  width: number
  height: number
}

export interface PriceScale {
  min: number
  max: number
}

/**
 * The price range to draw: closes for a line, the full high–low range for candles, with a
 * little air above and below so the extremes don't touch the edges.
 */
export function priceScale(candles: MarketCandle[], mode: ChartMode): PriceScale {
  const lows = candles.map((c) => (mode === 'candles' ? c.low : c.close))
  const highs = candles.map((c) => (mode === 'candles' ? c.high : c.close))
  const min = Math.min(...lows)
  const max = Math.max(...highs)
  const pad = (max - min || Math.abs(max) * 0.01 || 1) * 0.08
  return { min: min - pad, max: max + pad }
}

/** About `count` round price levels inside the scale, for grid lines and axis labels. */
export function priceTicks({ min, max }: PriceScale, count = 4): number[] {
  const raw = (max - min) / count
  const power = 10 ** Math.floor(Math.log10(raw))
  // The round step closest to the raw one, so the count stays near what was asked.
  const distance = (m: number) => Math.abs(Math.log((m * power) / raw))
  const step = [1, 2, 2.5, 5, 10].reduce((best, m) => (distance(m) < distance(best) ? m : best)) * power
  const ticks: number[] = []
  for (let tick = Math.ceil(min / step) * step; tick <= max; tick += step) ticks.push(Number(tick.toFixed(10)))
  return ticks
}

/** Each bar owns an equal slot; its center is where its candle and line point sit. */
export function xAt(index: number, count: number, width: number) {
  return ((index + 0.5) * width) / count
}

export function indexAt(x: number, count: number, width: number) {
  return Math.max(0, Math.min(count - 1, Math.floor((x / width) * count)))
}

export function yAt(price: number, { min, max }: PriceScale, height: number) {
  return (1 - (price - min) / (max - min)) * height
}

export function priceAt(y: number, { min, max }: PriceScale, height: number) {
  return max - (Math.max(0, Math.min(height, y)) / height) * (max - min)
}

export function linePath(candles: MarketCandle[], scale: PriceScale, plot: Plot) {
  return candles
    .map((c, i) => {
      const x = xAt(i, candles.length, plot.width).toFixed(1)
      const y = yAt(c.close, scale, plot.height).toFixed(1)
      return `${i ? 'L' : 'M'}${x},${y}`
    })
    .join(' ')
}

/** The line closed down to the bottom edge, for the soft fill under it. */
export function areaPath(candles: MarketCandle[], scale: PriceScale, plot: Plot) {
  if (!candles.length) return ''
  const first = xAt(0, candles.length, plot.width).toFixed(1)
  const last = xAt(candles.length - 1, candles.length, plot.width).toFixed(1)
  return `${linePath(candles, scale, plot)} L${last},${plot.height} L${first},${plot.height} Z`
}

export interface CandleShape {
  x: number
  /** Body top and height; a flat bar keeps a 1pt body so it stays visible. */
  top: number
  height: number
  wickTop: number
  wickBottom: number
  rising: boolean
}

export function candleWidth(count: number, width: number) {
  return Math.max(1, Math.min(12, (width / count) * 0.62))
}

export function candleShapes(candles: MarketCandle[], scale: PriceScale, plot: Plot): CandleShape[] {
  return candles.map((c, i) => {
    const open = yAt(c.open, scale, plot.height)
    const close = yAt(c.close, scale, plot.height)
    return {
      x: xAt(i, candles.length, plot.width),
      top: Math.min(open, close),
      height: Math.max(1, Math.abs(open - close)),
      wickTop: yAt(c.high, scale, plot.height),
      wickBottom: yAt(c.low, scale, plot.height),
      rising: c.close >= c.open,
    }
  })
}

/** Up to `count` evenly spaced bars to label on the time axis, kept off the very edges. */
export function timeTickIndexes(length: number, count = 4): number[] {
  if (length < 2) return []
  const slots = Math.min(count, length)
  return Array.from({ length: slots }, (_, i) => Math.round(((i + 0.5) / slots) * (length - 1)))
}

/** Short time-axis labels: hours for a day, weekdays for a week, dates beyond. */
export function timeLabel(iso: string, range: ChartRange) {
  const date = new Date(iso)
  if (range === '1D') return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  if (range === '1W') return date.toLocaleDateString('en-US', { weekday: 'short' })
  if (range === '1Y' || range === 'ALL') return date.toLocaleDateString('en-US', { month: 'short', year: '2-digit' })
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

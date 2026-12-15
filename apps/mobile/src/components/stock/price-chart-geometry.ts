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

/**
 * The window of bars on screen: `start` is the (fractional) bar at the left edge and `count`
 * how many bars fit across. Panning moves `start`; zooming changes `count`.
 */
export interface Viewport {
  start: number
  count: number
}

/** Fewest bars a zoom can show, so candles never grow past a readable width. */
export const MIN_BARS = 8

export function fullView(length: number): Viewport {
  return { start: 0, count: Math.max(1, length) }
}

function clampView(start: number, count: number, length: number): Viewport {
  const size = Math.max(Math.min(MIN_BARS, length), Math.min(length, count))
  return { start: Math.max(0, Math.min(length - size, start)), count: size }
}

/** Drag the bars with the finger: moving right reveals earlier bars. */
export function panView(view: Viewport, dx: number, width: number, length: number): Viewport {
  return clampView(view.start - (dx / width) * view.count, view.count, length)
}

/** Zoom time by `factor` (above 1 zooms in) around the bar under `anchorX`, which stays put. */
export function zoomView(view: Viewport, factor: number, anchorX: number, width: number, length: number) {
  const fraction = Math.max(0, Math.min(1, anchorX / width))
  const anchor = view.start + fraction * view.count
  const count = Math.max(Math.min(MIN_BARS, length), Math.min(length, view.count / factor))
  return clampView(anchor - fraction * count, count, length)
}

export type ViewLimit = 'closest' | 'widest' | 'start' | 'end'

/** Which limit the view rests against, if any, so a drag into one can be felt. */
export function viewLimit(view: Viewport, length: number): ViewLimit | null {
  if (view.count >= length) return 'widest'
  if (view.count <= Math.min(MIN_BARS, length)) return 'closest'
  if (view.start <= 0) return 'start'
  if (view.start + view.count >= length) return 'end'
  return null
}

/** The bars that touch the window, one either side so lines run off the edges cleanly. */
export function visibleRange(view: Viewport, length: number): [number, number] {
  return [Math.max(0, Math.floor(view.start) - 1), Math.min(length - 1, Math.ceil(view.start + view.count))]
}

/** Each bar owns an equal slot; its center is where its candle and line point sit. */
export function xAt(index: number, view: Viewport, width: number) {
  return ((index - view.start + 0.5) * width) / view.count
}

export function indexAt(x: number, view: Viewport, width: number, length: number) {
  return Math.max(0, Math.min(length - 1, Math.floor(view.start + (x / width) * view.count)))
}

/** Stretch prices around the middle: `factor` above 1 shows a wider range, so bars shrink. */
export function stretchScale({ min, max }: PriceScale, factor: number): PriceScale {
  const mid = (min + max) / 2
  const half = ((max - min) / 2) * factor
  return { min: mid - half, max: mid + half }
}

/** Drag prices with the finger: moving down reveals higher prices at the top. */
export function shiftScale({ min, max }: PriceScale, dy: number, height: number): PriceScale {
  const shift = (dy / height) * (max - min)
  return { min: min + shift, max: max + shift }
}

export function yAt(price: number, { min, max }: PriceScale, height: number) {
  return (1 - (price - min) / (max - min)) * height
}

export function priceAt(y: number, { min, max }: PriceScale, height: number) {
  return max - (Math.max(0, Math.min(height, y)) / height) * (max - min)
}

/** Draws `candles[from..to]`, placed by the viewport. */
export function linePath(
  candles: MarketCandle[],
  scale: PriceScale,
  plot: Plot,
  view: Viewport,
  from = 0,
  to = candles.length - 1,
) {
  const parts: string[] = []
  for (let i = from; i <= to; i++) {
    const x = xAt(i, view, plot.width).toFixed(1)
    const y = yAt(candles[i].close, scale, plot.height).toFixed(1)
    parts.push(`${i === from ? 'M' : 'L'}${x},${y}`)
  }
  return parts.join(' ')
}

/** The line closed down to the bottom edge, for the soft fill under it. */
export function areaPath(
  candles: MarketCandle[],
  scale: PriceScale,
  plot: Plot,
  view: Viewport,
  from = 0,
  to = candles.length - 1,
) {
  if (to < from) return ''
  const first = xAt(from, view, plot.width).toFixed(1)
  const last = xAt(to, view, plot.width).toFixed(1)
  return `${linePath(candles, scale, plot, view, from, to)} L${last},${plot.height} L${first},${plot.height} Z`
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

export function candleWidth(view: Viewport, width: number) {
  return Math.max(1, Math.min(18, (width / view.count) * 0.62))
}

export function candleShapes(
  candles: MarketCandle[],
  scale: PriceScale,
  plot: Plot,
  view: Viewport,
  from = 0,
  to = candles.length - 1,
): CandleShape[] {
  return candles.slice(from, to + 1).map((c, offset) => {
    const open = yAt(c.open, scale, plot.height)
    const close = yAt(c.close, scale, plot.height)
    return {
      x: xAt(from + offset, view, plot.width),
      top: Math.min(open, close),
      height: Math.max(1, Math.abs(open - close)),
      wickTop: yAt(c.high, scale, plot.height),
      wickBottom: yAt(c.low, scale, plot.height),
      rising: c.close >= c.open,
    }
  })
}

/** Up to `count` evenly spaced bars in the window to label on the time axis, off the edges. */
export function timeTickIndexes(view: Viewport, length: number, count = 4): number[] {
  if (length < 2) return []
  const slots = Math.min(count, Math.max(1, Math.floor(view.count)))
  const ticks = Array.from({ length: slots }, (_, i) => Math.floor(view.start + ((i + 0.5) / slots) * view.count))
  return [...new Set(ticks.filter((i) => i >= 0 && i < length))]
}

/** Short time-axis labels: hours for a day, weekdays for a week, dates beyond. */
export function timeLabel(iso: string, range: ChartRange) {
  const date = new Date(iso)
  if (range === '1D') return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  if (range === '1W') return date.toLocaleDateString('en-US', { weekday: 'short' })
  if (range === '1Y' || range === 'ALL') return date.toLocaleDateString('en-US', { month: 'short', year: '2-digit' })
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

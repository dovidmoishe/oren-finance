/** Evenly picks `count` values so a long series still draws a calm number of bars. */
export function sample(values: number[], count: number): number[] {
  if (values.length <= count) return values
  return Array.from({ length: count }, (_, i) => values[Math.round((i / (count - 1)) * (values.length - 1))])
}

/**
 * Bars keep a 20% floor so the lowest price still shows as a stub, not a gap. Each bar has a
 * fixed slot of `width / slots`, right-aligned, so a short series (early in the session) sits
 * at the right edge instead of spreading a few bars across the tile.
 */
export function barRects(values: number[], width: number, height: number, slots = values.length) {
  const min = Math.min(...values)
  const span = Math.max(...values) - min || 1
  const slot = width / Math.max(slots, values.length)
  const offset = width - slot * values.length
  const barWidth = Math.max(2, Math.min(4, slot * 0.45))
  return values.map((value, index) => {
    const barHeight = height * (0.2 + 0.8 * ((value - min) / span))
    return {
      x: offset + index * slot + (slot - barWidth) / 2,
      y: height - barHeight,
      width: barWidth,
      height: barHeight,
    }
  })
}

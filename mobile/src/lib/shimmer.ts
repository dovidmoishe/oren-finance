/**
 * How brightly a letter glows as the shimmer band passes: 1 at the band's centre,
 * easing to 0 at `radius` letters away. Runs on the UI thread.
 */
export function shimmerGlow(index: number, head: number, radius: number): number {
  'worklet'
  const distance = Math.abs(index - head)
  if (distance >= radius) return 0
  return 0.5 * (1 + Math.cos((Math.PI * distance) / radius))
}

/** Where the band's centre sits at `progress` (0–1), starting and ending fully off the text. */
export function shimmerHead(progress: number, length: number, radius: number): number {
  'worklet'
  return -radius + progress * (length + 2 * radius)
}

// Geometry for the landing ridge: a stock's daily closes drawn as the valley's mountain range.
// Coordinates are painting pixels (1672 x 941), the size of the landing painting.

export const PAINTING = { width: 1672, height: 941 } as const;

/**
 * Where the ridge lives in the painting. It is drawn behind the painted mountains (clipped to the
 * painting's traced skyline), so low closes sink out of sight and high closes tower into the sky.
 */
export const RIDGE = {
  x0: 190,
  x1: 1510,
  /** Lowest close sits here; the highest reaches `base - amp`. */
  base: 300,
  amp: 160,
  /** Both ends taper down to this line, behind the hills. */
  foot: 345,
  /** The fill ends here, well below the painted skyline. */
  floor: 400,
  samples: 150,
} as const;

/** The painting's skyline as a mask: white sky, black land (scripts/generate-valley-skyline.mjs). */
export const SKYLINE_MASK = "/landing/valley-skyline.png";

export type RidgePoint = { x: number; y: number };

/**
 * Resamples closes to a fixed count, smooths them lightly and normalises to 0..1, where 1 is the
 * highest close in the period. A flat series sits at the middle. Shape only, no price scale.
 */
export function ridgeHeights(closes: readonly number[], samples: number = RIDGE.samples): number[] {
  const values = closes.filter(Number.isFinite);
  if (values.length < 2) return [];
  const resampled = Array.from({ length: samples }, (_, i) => {
    const t = (i / (samples - 1)) * (values.length - 1);
    const low = Math.floor(t);
    const high = Math.min(values.length - 1, low + 1);
    return values[low] + (values[high] - values[low]) * (t - low);
  });
  const kernel = [1, 4, 6, 4, 1];
  const smooth = resampled.map((_, i) => {
    let sum = 0;
    let weight = 0;
    kernel.forEach((k, j) => {
      const value = resampled[i + j - 2];
      if (value !== undefined) {
        sum += value * k;
        weight += k;
      }
    });
    return sum / weight;
  });
  const min = Math.min(...smooth);
  const max = Math.max(...smooth);
  if (max === min) return smooth.map(() => 0.5);
  return smooth.map((value) => (value - min) / (max - min));
}

/** Blends two height lists of the same length; `t` runs 0..1. */
export function blendHeights(from: readonly number[], to: readonly number[], t: number): number[] {
  if (from.length !== to.length) return [...to];
  return to.map((value, i) => from[i] + (value - from[i]) * t);
}

/**
 * Heights to ridge points. Both ends taper into the hills, a little fixed roughness makes it read
 * as rock rather than a line chart, and `presence` (0..1) raises the whole range from the foot.
 */
export function ridgePoints(heights: readonly number[], presence = 1): RidgePoint[] {
  const n = heights.length;
  return heights.map((h, i) => {
    const u = n > 1 ? i / (n - 1) : 0;
    const edge = Math.min(1, Math.min(u, 1 - u) / 0.17);
    const taper = edge * edge * (3 - 2 * edge);
    const rough = ((Math.sin((i + 1) * 12.9898) * 43758.5453) % 1) * 2.6;
    const peak = RIDGE.base - h * RIDGE.amp + rough;
    return { x: RIDGE.x0 + u * (RIDGE.x1 - RIDGE.x0), y: RIDGE.foot + (peak - RIDGE.foot) * taper * presence };
  });
}

const f = (value: number) => value.toFixed(1);

/** The filled range, closed along the floor. */
export function ridgeFillPath(points: readonly RidgePoint[]) {
  if (!points.length) return "";
  const line = points.map((p) => `L${f(p.x)} ${f(p.y)}`).join("");
  return `M${f(points[0].x)} ${RIDGE.floor}${line}L${f(points.at(-1)!.x)} ${RIDGE.floor}Z`;
}

/**
 * The sunlit edge. The painted sun is on the left, so slopes rising to the right face it and catch
 * a warm rim; slopes falling to the right stay in the range's own colour.
 */
export function ridgeRimPath(points: readonly RidgePoint[]) {
  let rim = "";
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (b.y < a.y - 0.15) rim += `M${f(a.x)} ${f(a.y)}L${f(b.x)} ${f(b.y)}`;
  }
  return rim;
}

/** "May 12 – Nov 27", from the first and last candle timestamps. */
export function ridgePeriod(from: string, to: string) {
  const format = (value: string) => new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return `${format(from)} – ${format(to)}`;
}

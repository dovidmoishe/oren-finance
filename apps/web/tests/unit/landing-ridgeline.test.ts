import { describe, expect, it } from "vitest";
import { RIDGE, blendHeights, ridgeFillPath, ridgeHeights, ridgePeriod, ridgePoints } from "@/components/landing/ridgeline";

describe("landing ridgeline", () => {
  it("keeps the shape of the closes and spans 0..1", () => {
    const closes = Array.from({ length: 140 }, (_, i) => 100 + Math.sin(i / 9) * 20 + i * 0.3);
    const heights = ridgeHeights(closes);
    expect(heights).toHaveLength(RIDGE.samples);
    expect(heights.every(Number.isFinite)).toBe(true);
    expect(Math.min(...heights)).toBe(0);
    expect(Math.max(...heights)).toBe(1);
    // A falling series ends lower than it starts; the ridge must not flip that.
    const falling = ridgeHeights(Array.from({ length: 60 }, (_, i) => 220 - i));
    expect(falling[0]).toBeGreaterThan(falling.at(-1)!);
  });

  it("never draws a fake mountain for flat, empty or broken series", () => {
    expect(ridgeHeights([50, 50, 50, 50]).every((h) => h === 0.5)).toBe(true);
    expect(ridgeHeights([])).toHaveLength(0);
    expect(ridgeHeights([42, Number.NaN])).toHaveLength(0);
  });

  it("stays in its band, tapers into the hills and rises with presence", () => {
    const points = ridgePoints(ridgeHeights(Array.from({ length: 100 }, (_, i) => (i % 20) + 10)));
    for (const p of points) {
      expect(p.x).toBeGreaterThanOrEqual(RIDGE.x0);
      expect(p.x).toBeLessThanOrEqual(RIDGE.x1);
      expect(p.y).toBeGreaterThanOrEqual(RIDGE.base - RIDGE.amp - 3);
      expect(p.y).toBeLessThanOrEqual(RIDGE.foot + 3);
    }
    expect(points[0].y).toBeCloseTo(RIDGE.foot, 2);
    expect(points.at(-1)!.y).toBeCloseTo(RIDGE.foot, 2);
    const heights = ridgeHeights(Array.from({ length: 100 }, (_, i) => (i % 20) + 10));
    expect(ridgePoints(heights, 0).every((p) => Math.abs(p.y - RIDGE.foot) < 0.01)).toBe(true);
    expect(ridgeFillPath(points)).toMatch(/^M[\d.]+ 400L.*Z$/);
  });

  it("blends between two stocks and reads the period in plain dates", () => {
    const a = [0, 0.5, 1];
    const b = [1, 0.5, 0];
    expect(blendHeights(a, b, 0)).toEqual(a);
    expect(blendHeights(a, b, 1)).toEqual(b);
    expect(blendHeights(a, b, 0.5)).toEqual([0.5, 0.5, 0.5]);
    expect(ridgePeriod("2026-05-12T00:00:00.000Z", "2026-11-27T00:00:00.000Z")).toBe("May 12 – Nov 27");
  });
});

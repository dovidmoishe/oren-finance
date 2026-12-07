// @vitest-environment node
import { describe, expect, it } from "vitest";
import { crowd, feeDots, galaxy, gridColumns, monthBars } from "@/lib/wrapped-viz";

describe("Wrapped visualisations", () => {
  it("draws one galaxy dot per trade, buys in their real share", () => {
    const { dots, perDot } = galaxy({ trades: 214, buys: 131 }, "abc");
    expect(perDot).toBe(1);
    expect(dots).toHaveLength(214);
    expect(dots.filter((dot) => dot.buy)).toHaveLength(131);
    expect(dots.every((dot) => Math.hypot(dot.x, dot.y) <= 0.97)).toBe(true);
    expect(galaxy({ trades: 214, buys: 131 }, "abc").dots).toEqual(dots);
  });

  it("makes each dot stand for several past 600 trades", () => {
    const { dots, perDot } = galaxy({ trades: 5000, buys: 2500 }, "x");
    expect(perDot).toBe(9);
    expect(dots.length).toBeLessThanOrEqual(600);
  });

  it("lights the top X% of the crowd and rings the last of them", () => {
    const people = crowd(12);
    expect(people.filter((person) => person.lit)).toHaveLength(12);
    expect(people.findIndex((person) => person.me)).toBe(11);
    expect(crowd(0).filter((person) => person.lit)).toHaveLength(1);
  });

  it("draws one fee dot per transaction, grouped past 300", () => {
    expect(feeDots({ transactions: 40 }).dots).toHaveLength(40);
    const many = feeDots({ transactions: 1000 });
    expect(many.perDot).toBe(4);
    expect(many.dots.length).toBeLessThanOrEqual(300);
  });

  it("uses real month counts, or just the busiest month on older cards", () => {
    const real = monthBars({ monthly: [0, 2, 0, 0, 0, 0, 0, 0, 0, 4, 0, 0], busiestMonth: { month: 10, trades: 4 } });
    expect(real[9].height).toBe(1);
    expect(real[1].height).toBeGreaterThan(0.5);
    expect(real[1].height).toBeLessThan(1);
    expect(real[9].lit).toBe(true);
    const old = monthBars({ busiestMonth: { month: 3, trades: 7 } });
    expect(old[2].count).toBe(7);
    expect(old.filter((bar) => bar.lit)).toHaveLength(1);
  });

  it("keeps grid columns roughly square and capped", () => {
    expect(gridColumns(100)).toBe(10);
    expect(gridColumns(1000)).toBe(20);
  });
});

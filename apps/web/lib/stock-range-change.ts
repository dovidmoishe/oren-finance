import type { MarketChartRange } from "@/components/charts";

export type RangeChange = { amount: number; percent: number };

/**
 * How far the shown price moved over the chart's range. 24H uses the server's
 * 24h change, so it matches the markets list; longer ranges measure from the
 * first close the chart draws. Unknown inputs give undefined, never zero.
 */
export function rangeChange(input: {
  range: MarketChartRange;
  price?: number;
  change24hPct?: number;
  firstClose?: number;
}): RangeChange | undefined {
  const { range, price, change24hPct, firstClose } = input;
  if (!isPositive(price)) return undefined;
  if (range === "24H") {
    if (!Number.isFinite(change24hPct) || change24hPct === undefined || change24hPct <= -100) return undefined;
    return { amount: price - price / (1 + change24hPct / 100), percent: change24hPct };
  }
  if (!isPositive(firstClose)) return undefined;
  const amount = price - firstClose;
  return { amount, percent: (amount / firstClose) * 100 };
}

function isPositive(value: number | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

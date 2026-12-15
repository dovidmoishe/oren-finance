import { mulberry32 } from './synthetic';

/**
 * Display statistics over equity curves. Equity is exact in the ledger;
 * these floats describe it and never feed back into a fill.
 */

export function dailyLogReturns(equity: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < equity.length; i++)
    out.push(Math.log(equity[i] / equity[i - 1]));
  return out;
}

export function maxDrawdownPct(equity: number[]): number {
  let peak = -Infinity;
  let worst = 0;
  for (const e of equity) {
    peak = Math.max(peak, e);
    worst = Math.max(worst, 1 - e / peak);
  }
  return 100 * worst;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export interface BootstrapOptions {
  blockLength: number;
  resamples: number;
  seed: number;
  confidence: number;
}

/**
 * Moving-block bootstrap of the mean: resample whole runs of consecutive
 * days so serial dependence (a regime lasting weeks) stays inside each
 * draw, and return the percentile interval. Seeded, so the interval is
 * reproducible.
 */
export function blockBootstrapMean(
  xs: number[],
  o: BootstrapOptions,
): { mean: number; low: number; high: number } {
  const n = xs.length;
  const length = Math.min(o.blockLength, n);
  const next = mulberry32(o.seed);
  const starts = n - length + 1;
  const draws: number[] = [];
  for (let r = 0; r < o.resamples; r++) {
    let sum = 0;
    let taken = 0;
    while (taken < n) {
      const start = next() % starts;
      for (let k = 0; k < length && taken < n; k++, taken++)
        sum += xs[start + k];
    }
    draws.push(sum / n);
  }
  draws.sort((a, b) => a - b);
  const tail = (1 - o.confidence) / 2;
  return {
    mean: mean(xs),
    low: quantile(draws, tail),
    high: quantile(draws, 1 - tail),
  };
}

export interface PairedComparison {
  status: 'ok' | 'insufficient_sample';
  pairedDays: number;
  /** Calendar months with at least one paired day. */
  blocks: number;
  /** Months where A's summed log return beat B's, of `blocks`. */
  blocksAhead: number;
  /** Mean daily log-return difference A − B, in basis points. */
  meanDailyDiffBps: number | null;
  ciDailyDiffBps: [number, number] | null;
  /** Summed log-return difference over the window, in basis points. */
  totalLogDiffBps: number | null;
}

/**
 * A against B on the same sessions of the same window. Days are paired by
 * date, so both arms face the same market each day; with fewer days or
 * months than the protocol's minimum no interval is given.
 */
export function pairedComparison(
  a: { date: string; equity: number }[],
  b: { date: string; equity: number }[],
  o: BootstrapOptions & { minPairedDays: number; minBlocks: number },
): PairedComparison {
  const bByDate = new Map(b.map((p) => [p.date, p.equity]));
  const pairs = a
    .filter((p) => bByDate.has(p.date))
    .map((p) => ({ date: p.date, a: p.equity, b: bByDate.get(p.date) ?? NaN }));
  const diffs: { month: string; d: number }[] = [];
  for (let i = 1; i < pairs.length; i++)
    diffs.push({
      month: pairs[i].date.slice(0, 7),
      d:
        Math.log(pairs[i].a / pairs[i - 1].a) -
        Math.log(pairs[i].b / pairs[i - 1].b),
    });
  const byMonth = new Map<string, number>();
  for (const x of diffs)
    byMonth.set(x.month, (byMonth.get(x.month) ?? 0) + x.d);
  const base = {
    pairedDays: diffs.length,
    blocks: byMonth.size,
    blocksAhead: [...byMonth.values()].filter((v) => v > 0).length,
  };
  if (diffs.length < o.minPairedDays || byMonth.size < o.minBlocks)
    return {
      status: 'insufficient_sample',
      ...base,
      meanDailyDiffBps: null,
      ciDailyDiffBps: null,
      totalLogDiffBps: null,
    };
  const ci = blockBootstrapMean(
    diffs.map((x) => x.d),
    o,
  );
  return {
    status: 'ok',
    ...base,
    meanDailyDiffBps: ci.mean * 10_000,
    ciDailyDiffBps: [ci.low * 10_000, ci.high * 10_000],
    totalLogDiffBps: diffs.reduce((s, x) => s + x.d, 0) * 10_000,
  };
}

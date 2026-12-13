import { mulberry32 } from '../bench/portfolios/synthetic';

export type RegimeKey =
  'selloff' | 'pullback' | 'sideways' | 'rally' | 'volatile_rally';

export interface WindowMetrics {
  net: number;
  drawdown: number;
  score: number;
  fills: number;
  fees: number;
  endingEquity: number;
  volatility: number;
  equity: number[];
}

export interface RegimeInfo {
  key: RegimeKey;
  label: string;
}

export interface BlindWindowSummary {
  net: number;
  drawdown: number;
  score: number;
  excess: number;
}

/** Net, drawdown and score of one strategy in one window. */
export interface WindowResult {
  net: number;
  drawdown: number;
  score: number;
}

/** One strategy across every window. */
export interface AttemptSummary<T extends WindowResult = WindowResult> {
  score: number;
  net: number;
  drawdown: number;
  results: T[];
}

/** A low and a high bound, in that order. */
export type Interval = [number, number];

export interface ModelSummary {
  /** Median, across the model's valid attempts, of each attempt's mean window score. */
  score: number | null;
  /** 90% bootstrap interval for `score`, resampling attempts. Null without a valid attempt. */
  scoreInterval: Interval | null;
  medianNet: number | null;
  medianExcess: number | null;
  bestAttemptNet: number | null;
  worstAttemptNet: number | null;
  medianDrawdown: number | null;
  worstDrawdown: number | null;
  /** Shares of strategy × window runs, in percent. */
  beatEqualRate: number | null;
  beatScoreRate: number | null;
  /** Runs that scored above holding cash, which scores 0. */
  beatCashRate: number | null;
  profitableRate: number | null;
  scoreSpread: number | null;
  validCount: number;
  totalCount: number;
  reliabilityPct: number;
  byWindow: (BlindWindowSummary | null)[];
}

export interface ModelDimensions extends ModelSummary {
  /** Best and worst rank the score interval allows. Null without a valid attempt. */
  rankBand: Interval | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function windowMetrics(points: number[][]): WindowMetrics {
  if (!points.length) throw new Error('Empty window');
  const first = points[0][0];
  const last = points[points.length - 1];
  const net = (last[0] / first - 1) * 100;
  const drawdown = Math.max(...points.map((row) => row[3])) / 100;
  const returns: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1][0];
    if (prev > 0) returns.push(points[i][0] / prev - 1);
  }
  let volatility = 0;
  if (returns.length > 1) {
    const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
    const variance =
      returns.reduce((acc, r) => acc + (r - mean) * (r - mean), 0) /
      (returns.length - 1);
    volatility = Math.sqrt(variance * 252) * 100;
  }
  return {
    net,
    drawdown,
    score: net - drawdown,
    fills: last[2] ?? 0,
    fees: last[1] ?? 0,
    endingEquity: last[0],
    volatility: round2(volatility),
    equity: points.map((row) => round2(row[0])),
  };
}

export function median(values: number[]) {
  if (!values.length) throw new Error('Empty sample');
  const sorted = [...values].sort((a, b) => a - b);
  return (
    (sorted[Math.floor((values.length - 1) / 2)] +
      sorted[Math.floor(values.length / 2)]) /
    2
  );
}

export function mean(values: number[]) {
  if (!values.length) throw new Error('Empty sample');
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/**
 * One strategy's result: the mean over every window. A median of four windows
 * is the mean of the middle two, which would leave the worst window (usually
 * the selloff) out of the score entirely.
 */
export function summarizeAttempt<T extends WindowResult>(
  results: T[],
): AttemptSummary<T> {
  return {
    results,
    score: mean(results.map((r) => r.score)),
    net: mean(results.map((r) => r.net)),
    drawdown: mean(results.map((r) => r.drawdown)),
  };
}

export function percentile(values: number[], p: number) {
  if (!values.length) throw new Error('Empty sample');
  const sorted = [...values].sort((a, b) => a - b);
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export function classifyRegime(equal: {
  net: number;
  drawdown: number;
}): RegimeInfo {
  if (equal.net <= -10 || equal.drawdown >= 14) {
    return { key: 'selloff', label: 'Selloff' };
  }
  if (equal.net <= -3) {
    return { key: 'pullback', label: 'Pullback' };
  }
  if (equal.net >= 10 && equal.drawdown >= 8) {
    return { key: 'volatile_rally', label: 'Volatile Rally' };
  }
  if (equal.net >= 5) {
    return { key: 'rally', label: 'Steady Rally' };
  }
  return { key: 'sideways', label: 'Sideways' };
}

export function extractStrategyMeta(source: string) {
  const [rawName = '', rawSummary = ''] = source
    .split('\n', 2)
    .map((s) => s.replace(/^\s*\/\/\s*/, '').trim());
  const title =
    rawName.replaceAll('_', ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase()) ||
    'Untitled Strategy';
  return { title, summary: rawSummary };
}

/** A stable 32-bit seed from a model id (FNV-1a), so a rerun draws the same resamples. */
export function seedFromId(id: string) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export const BOOTSTRAP_RESAMPLES = 2000;

/**
 * A 90% interval for the median of `values`: the 5th and 95th percentiles of
 * the medians of seeded resamples drawn with replacement. Null for an empty
 * sample. With few values it is wide, and with one it has no width at all,
 * which says nothing about that model's certainty.
 */
export function bootstrapMedianInterval(
  values: number[],
  seed: number,
  resamples = BOOTSTRAP_RESAMPLES,
): Interval | null {
  if (!values.length) return null;
  const next = mulberry32(seed);
  // The modulo bias of a 32-bit draw over at most a few dozen values is below 1e-8.
  const medians = Array.from({ length: resamples }, () =>
    median(values.map(() => values[next() % values.length])),
  );
  return [percentile(medians, 0.05), percentile(medians, 0.95)];
}

/**
 * The ranks each interval allows among the models that have one. Best is one
 * more than the models whose whole interval lies above; worst is the ranked
 * models less those whose whole interval lies below. Overlapping intervals
 * share ranks: the data does not separate them.
 */
export function rankBands(intervals: (Interval | null)[]): (Interval | null)[] {
  const ranked = intervals.filter((i): i is Interval => i !== null);
  return intervals.map(
    (own) =>
      own && [
        1 + ranked.filter((other) => other[0] > own[1]).length,
        ranked.length - ranked.filter((other) => other[1] < own[0]).length,
      ],
  );
}

/** Adds each model's rank band from its score interval. */
export function withRankBands<T extends ModelSummary>(
  summaries: T[],
): (T & { rankBand: Interval | null })[] {
  const bands = rankBands(summaries.map((s) => s.scoreInterval));
  return summaries.map((s, i) => ({ ...s, rankBand: bands[i] }));
}

function emptySummary(totalCount: number, windows: number): ModelSummary {
  return {
    score: null,
    scoreInterval: null,
    medianNet: null,
    medianExcess: null,
    bestAttemptNet: null,
    worstAttemptNet: null,
    medianDrawdown: null,
    worstDrawdown: null,
    beatEqualRate: null,
    beatScoreRate: null,
    beatCashRate: null,
    profitableRate: null,
    scoreSpread: null,
    validCount: 0,
    totalCount,
    reliabilityPct: 0,
    byWindow: Array.from({ length: windows }, () => null),
  };
}

/** Shares, in percent, of strategy × window runs that clear each baseline. */
function runRates(attempts: AttemptSummary[], equalResults: WindowResult[]) {
  const runs = attempts.flatMap((a) =>
    a.results.map((r, i) => ({ r, eq: equalResults[i] })),
  );
  const share = (hit: (run: (typeof runs)[number]) => boolean) =>
    runs.length ? (runs.filter(hit).length / runs.length) * 100 : null;
  return {
    beatEqualRate: share(({ r, eq }) => r.net > eq.net),
    beatScoreRate: share(({ r, eq }) => r.score > eq.score),
    // Cash ends where it started with no drawdown, so it scores 0.
    beatCashRate: share(({ r }) => r.score > 0),
    profitableRate: share(({ r }) => r.net > 0),
    worstDrawdown: Math.max(0, ...runs.map(({ r }) => r.drawdown)),
  };
}

function windowSummaries(
  attempts: AttemptSummary[],
  equalResults: WindowResult[],
): BlindWindowSummary[] {
  return equalResults.map((eq, i) => {
    const net = median(attempts.map((a) => a.results[i].net));
    return {
      net,
      drawdown: median(attempts.map((a) => a.results[i].drawdown)),
      score: median(attempts.map((a) => a.results[i].score)),
      excess: net - eq.net,
    };
  });
}

/**
 * One model at one fee rate. Each attempt already averages its windows; the
 * model's figures are medians across its valid attempts. `seed` fixes the
 * bootstrap draws.
 */
export function summarizeModel(
  validAttempts: AttemptSummary[],
  equalResults: WindowResult[],
  totalCount: number,
  seed: number,
): ModelSummary {
  const validCount = validAttempts.length;
  if (!validCount) return emptySummary(totalCount, equalResults.length);
  const scores = validAttempts.map((a) => a.score);
  const nets = validAttempts.map((a) => a.net);
  const equalNet = mean(equalResults.map((eq) => eq.net));
  return {
    score: median(scores),
    scoreInterval: bootstrapMedianInterval(scores, seed),
    medianNet: median(nets),
    medianExcess: median(nets.map((net) => net - equalNet)),
    bestAttemptNet: Math.max(...nets),
    worstAttemptNet: Math.min(...nets),
    medianDrawdown: median(validAttempts.map((a) => a.drawdown)),
    ...runRates(validAttempts, equalResults),
    scoreSpread: percentile(scores, 0.75) - percentile(scores, 0.25),
    validCount,
    totalCount,
    reliabilityPct: totalCount > 0 ? (validCount / totalCount) * 100 : 0,
    byWindow: windowSummaries(validAttempts, equalResults),
  };
}

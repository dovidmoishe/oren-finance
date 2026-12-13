import {
  bootstrapMedianInterval,
  classifyRegime,
  extractStrategyMeta,
  median,
  percentile,
  rankBands,
  seedFromId,
  summarizeAttempt,
  summarizeModel,
  windowMetrics,
  withRankBands,
} from './blind';

it('penalizes the deepest interim drawdown even after recovery', () => {
  const result = windowMetrics([
    [10000, 0, 0, 0],
    [9000, 5, 2, 1000],
    [10500, 12, 4, 0],
  ]);
  expect(result.score).toBeCloseTo(-5);
  expect(result.fills).toBe(4);
  expect(result.fees).toBe(12);
  expect(result.equity).toEqual([10000, 9000, 10500]);
  expect(result.volatility).toBeGreaterThan(0);
});

it('keeps a single exceptional attempt from dominating a model', () => {
  expect(median([-5, 1, 3, 200])).toBe(2);
  expect(median([200, -5, 1])).toBe(1);
  expect(percentile([1, 2, 3, 4, 5], 0.25)).toBe(2);
  expect(percentile([1, 2, 3, 4, 5], 0.75)).toBe(4);
});

it('classifies market regimes from equal-weight net return and drawdown', () => {
  expect(classifyRegime({ net: -13.06, drawdown: 14.77 }).key).toBe('selloff');
  expect(classifyRegime({ net: -8.99, drawdown: 11.53 }).key).toBe('pullback');
  expect(classifyRegime({ net: 13.31, drawdown: 8.77 }).key).toBe(
    'volatile_rally',
  );
  expect(classifyRegime({ net: 11.82, drawdown: 5.74 }).key).toBe('rally');
  expect(classifyRegime({ net: 1.2, drawdown: 3.1 }).key).toBe('sideways');
});

it('summarizes model dimensions across attempts and windows including failures', () => {
  const equal = [
    { net: -10, drawdown: 12, score: -22 },
    { net: 10, drawdown: 6, score: 4 },
  ];
  const valid = [
    {
      net: 2,
      drawdown: 4,
      score: -2,
      results: [
        { net: -2, drawdown: 4, score: -6 },
        { net: 6, drawdown: 4, score: 2 },
      ],
    },
    {
      net: 4,
      drawdown: 2,
      score: 2,
      results: [
        { net: 0, drawdown: 2, score: -2 },
        { net: 8, drawdown: 2, score: 6 },
      ],
    },
  ];
  const summary = summarizeModel(valid, equal, 3, 1);
  expect(summary.validCount).toBe(2);
  expect(summary.totalCount).toBe(3);
  expect(summary.reliabilityPct).toBeCloseTo(66.6667, 3);
  expect(summary.score).toBe(0);
  expect(summary.medianNet).toBe(3);
  expect(summary.medianDrawdown).toBe(3);
  expect(summary.worstDrawdown).toBe(4);
  expect(summary.beatEqualRate).toBe(50);
  expect(summary.beatScoreRate).toBe(75);
  expect(summary.profitableRate).toBe(50);
  expect(summary.byWindow[0]?.excess).toBe(9);
  expect(summary.byWindow[1]?.excess).toBe(-3);
});

it('extracts title and summary from leading strategy comments', () => {
  expect(
    extractStrategyMeta(
      '// adaptive_gold_shield\n// Rotates into GLD on drawdowns.\nconst params = {};',
    ),
  ).toEqual({
    title: 'Adaptive Gold Shield',
    summary: 'Rotates into GLD on drawdowns.',
  });
});

const windowOf = (net: number, drawdown: number) => ({
  net,
  drawdown,
  score: net - drawdown,
});

it('lets the worst window move an attempt instead of dropping it', () => {
  const calm = [windowOf(6, 2), windowOf(5, 2), windowOf(4, 2)];
  const mild = summarizeAttempt([...calm, windowOf(-2, 4)]);
  const crash = summarizeAttempt([...calm, windowOf(-20, 24)]);
  // A median of four would score both 2.5: the mean of the middle two.
  expect(mild.score).toBeCloseTo(0.75);
  expect(crash.score).toBeCloseTo(-8.75);
  expect(crash.net).toBeCloseTo(-1.25);
  expect(crash.drawdown).toBeCloseTo(7.5);
});

it('counts a profitable run that drew down more than it made as behind cash', () => {
  const equal = [windowOf(1, 1), windowOf(1, 1), windowOf(1, 1)];
  const attempt = summarizeAttempt([
    windowOf(3, 5),
    windowOf(4, 1),
    windowOf(2, 2),
  ]);
  const summary = summarizeModel([attempt], equal, 1, 1);
  expect(summary.profitableRate).toBe(100);
  // Scores are -2, 3 and 0; matching cash at 0 is not beating it.
  expect(summary.beatCashRate).toBeCloseTo(33.3333, 3);
});

describe('score intervals and rank bands', () => {
  const equal = [windowOf(0, 0)];
  const model = (id: string, scores: number[]) =>
    summarizeModel(
      scores.map((score) => summarizeAttempt([windowOf(score, 0)])),
      equal,
      10,
      seedFromId(id),
    );
  const strong = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
  const near = [9, 11, 12.5, 13.5, 14, 15.5, 16, 18, 19, 21];
  const weak = [-9, -8, -7, -6, -5, -4, -3, -2, -1, 0];

  it('separates two clearly different models and ties two overlapping ones', () => {
    const rows = withRankBands([
      model('strong', strong),
      model('weak', weak),
      model('near', near),
      model('silent', []),
    ]);
    const [a, b, c, none] = rows;
    expect(a.scoreInterval?.[0]).toBeLessThanOrEqual(a.score ?? NaN);
    expect(a.scoreInterval?.[1]).toBeGreaterThanOrEqual(a.score ?? NaN);
    expect(b.scoreInterval?.[1]).toBeLessThan(a.scoreInterval?.[0] ?? NaN);
    expect(a.rankBand).toEqual([1, 2]);
    expect(c.rankBand).toEqual([1, 2]);
    expect(b.rankBand).toEqual([3, 3]);
    // A model with no valid attempt has no interval and takes no rank from the others.
    expect(none.scoreInterval).toBeNull();
    expect(none.rankBand).toBeNull();
  });

  it('draws the same interval on every run and a different one per seed', () => {
    const first = bootstrapMedianInterval(near, seedFromId('near'));
    expect(bootstrapMedianInterval(near, seedFromId('near'))).toEqual(first);
    expect(first?.[0]).toBeLessThan(first?.[1] ?? NaN);
    // Few resamples leave the draws visible, so a seed that is ignored shows.
    expect(bootstrapMedianInterval(near, 1, 20)).not.toEqual(
      bootstrapMedianInterval(near, 2, 20),
    );
  });

  it('ranks touching intervals together and only strict gaps apart', () => {
    expect(
      rankBands([
        [5, 8],
        [8, 9],
        [1, 4],
      ]),
    ).toEqual([
      [1, 2],
      [1, 2],
      [3, 3],
    ]);
  });
});

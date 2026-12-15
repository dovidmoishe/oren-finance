import {
  boundedPercents,
  equalPlan,
  keptWeights,
  planForCard,
  planFromModel,
  splitCents,
  WEIGHT_MAX,
  WEIGHT_MIN,
} from './x-card.basket-plan';

const stocks = [
  { assetId: 'nvda', ticker: 'NVDA' },
  { assetId: 'sbux', ticker: 'SBUX' },
  { assetId: 'ttwo', ticker: 'TTWO' },
];
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

describe('boundedPercents', () => {
  it('keeps whole weights that already fit', () => {
    expect(boundedPercents([50, 30, 20])).toEqual([50, 30, 20]);
  });

  it('renormalises to exactly 100 with the largest remainder, ties to the first', () => {
    expect(boundedPercents([1, 1, 1])).toEqual([34, 33, 33]);
    expect(boundedPercents([2, 1])).toEqual([67, 33]);
    expect(boundedPercents([60, 60, 60])).toEqual([34, 33, 33]);
  });

  it('holds every weight within 10 to 80', () => {
    for (const raw of [
      [1000, 1, 1],
      [95, 3, 2],
      [80, 80, 10],
      [1, 0, 0],
      [7, 3],
      [100, 1],
      [Number.NaN, -4, 9],
    ]) {
      const percents = boundedPercents(raw);
      expect(sum(percents)).toBe(100);
      for (const percent of percents) {
        expect(Number.isInteger(percent)).toBe(true);
        expect(percent).toBeGreaterThanOrEqual(WEIGHT_MIN);
        expect(percent).toBeLessThanOrEqual(WEIGHT_MAX);
      }
    }
    expect(boundedPercents([1000, 1, 1])).toEqual([80, 10, 10]);
    expect(boundedPercents([100, 1])).toEqual([80, 20]);
  });

  it('gives a lone stock 100 and nothing to an empty list', () => {
    expect(boundedPercents([7])).toEqual([100]);
    expect(boundedPercents([])).toEqual([]);
  });
});

describe('equalPlan', () => {
  it('splits equally with source equal', () => {
    expect(equalPlan(stocks)).toEqual({
      source: 'equal',
      weights: [
        { assetId: 'nvda', weightPercent: 34 },
        { assetId: 'sbux', weightPercent: 33 },
        { assetId: 'ttwo', weightPercent: 33 },
      ],
    });
  });
});

describe('planFromModel', () => {
  const answer = (weights: unknown[]) => ({ weights });

  it('maps the model weights onto the card order and keeps clean reasons', () => {
    const plan = planFromModel(
      stocks,
      answer([
        { ticker: 'SBUX', weight: 30, reason: 'coffee runs come up often' },
        {
          ticker: 'NVDA',
          weight: 50,
          reason: 'most of the posts are about late-night coding',
        },
        { ticker: 'TTWO', weight: 20, reason: '' },
      ]),
    );
    expect(plan).toEqual({
      source: 'ai',
      weights: [
        {
          assetId: 'nvda',
          weightPercent: 50,
          reason: 'most of the posts are about late-night coding',
        },
        {
          assetId: 'sbux',
          weightPercent: 30,
          reason: 'coffee runs come up often',
        },
        { assetId: 'ttwo', weightPercent: 20 },
      ],
    });
  });

  it('clamps out-of-range weights and renormalises', () => {
    const plan = planFromModel(
      stocks,
      answer([
        { ticker: 'NVDA', weight: 97, reason: 'gpu talk' },
        { ticker: 'SBUX', weight: 2, reason: 'coffee' },
        { ticker: 'TTWO', weight: 1, reason: 'games' },
      ]),
    );
    expect(plan?.weights.map((weight) => weight.weightPercent)).toEqual([
      80, 10, 10,
    ]);
  });

  it('drops reasons that fail the card copy rules', () => {
    const plan = planFromModel(
      stocks,
      answer([
        { ticker: 'NVDA', weight: 40, reason: 'you should buy this stock' },
        { ticker: 'SBUX', weight: 30, reason: 'up 20% this year' },
        { ticker: 'TTWO', weight: 30, reason: 'big returns ahead' },
      ]),
    );
    expect(plan?.weights.every((weight) => !weight.reason)).toBe(true);
  });

  it('refuses answers that miss, repeat or invent a stock, or use fractions', () => {
    const ok = { ticker: 'NVDA', weight: 40, reason: 'x' };
    const sb = { ticker: 'SBUX', weight: 30, reason: 'x' };
    const tt = { ticker: 'TTWO', weight: 30, reason: 'x' };
    expect(planFromModel(stocks, answer([ok, sb]))).toBeNull();
    expect(planFromModel(stocks, answer([ok, ok, sb]))).toBeNull();
    expect(
      planFromModel(stocks, answer([ok, sb, { ...tt, ticker: 'AAPL' }])),
    ).toBeNull();
    expect(
      planFromModel(stocks, answer([ok, sb, { ...tt, weight: 30.5 }])),
    ).toBeNull();
    expect(planFromModel(stocks, { nope: true })).toBeNull();
    expect(planFromModel(stocks, null)).toBeNull();
  });
});

describe('planForCard', () => {
  it('uses a stored plan that covers exactly the card stocks', () => {
    const stored = {
      source: 'ai' as const,
      weights: [
        { assetId: 'ttwo', weightPercent: 20 },
        { assetId: 'nvda', weightPercent: 50, reason: 'gpu talk' },
        { assetId: 'sbux', weightPercent: 30 },
      ],
    };
    expect(planForCard(stocks, stored)).toEqual({
      source: 'ai',
      weights: [
        { assetId: 'nvda', weightPercent: 50, reason: 'gpu talk' },
        { assetId: 'sbux', weightPercent: 30 },
        { assetId: 'ttwo', weightPercent: 20 },
      ],
    });
  });

  it('falls back to equal for a missing or mismatched plan', () => {
    expect(planForCard(stocks, null)).toEqual(equalPlan(stocks));
    expect(planForCard(stocks, undefined)).toEqual(equalPlan(stocks));
    expect(
      planForCard(stocks, {
        source: 'ai',
        weights: [
          { assetId: 'nvda', weightPercent: 60 },
          { assetId: 'sbux', weightPercent: 40 },
        ],
      }),
    ).toEqual(equalPlan(stocks));
    expect(
      planForCard(stocks, {
        source: 'ai',
        weights: [
          { assetId: 'nvda', weightPercent: 60 },
          { assetId: 'sbux', weightPercent: 30 },
          { assetId: 'ttwo', weightPercent: 30 },
        ],
      }),
    ).toEqual(equalPlan(stocks));
  });
});

describe('keptWeights', () => {
  const plan = {
    source: 'ai' as const,
    weights: [
      { assetId: 'nvda', weightPercent: 60, reason: 'gpu talk' },
      { assetId: 'sbux', weightPercent: 30 },
      { assetId: 'ttwo', weightPercent: 10 },
    ],
  };

  it('renormalises over the kept stocks', () => {
    expect(keptWeights(plan, ['sbux', 'ttwo'])).toEqual([
      { assetId: 'sbux', weightPercent: 75 },
      { assetId: 'ttwo', weightPercent: 25 },
    ]);
    expect(keptWeights(plan, ['nvda', 'ttwo'])).toEqual([
      { assetId: 'nvda', weightPercent: 80, reason: 'gpu talk' },
      { assetId: 'ttwo', weightPercent: 20 },
    ]);
    expect(keptWeights(plan, ['sbux'])).toEqual([
      { assetId: 'sbux', weightPercent: 100 },
    ]);
  });
});

describe('splitCents', () => {
  it('splits whole cents by weight and adds up exactly', () => {
    expect(splitCents(10_000, [50, 30, 20], 100)).toEqual([
      5_000, 3_000, 2_000,
    ]);
    expect(splitCents(1_000, [34, 33, 33], 100)).toEqual([340, 330, 330]);
    const odd = splitCents(1_001, [34, 33, 33], 100);
    expect(odd && sum(odd)).toBe(1_001);
    expect(splitCents(1, [100], 1)).toEqual([1]);
  });

  it('lifts a small leg to the minimum and splits the rest by weight', () => {
    // $5 at 80/10/10 would give $0.50 legs: each gets $1 and the big leg the rest.
    expect(splitCents(500, [80, 10, 10], 100)).toEqual([300, 100, 100]);
    const legs = splitCents(345, [70, 20, 10], 100);
    expect(legs).not.toBeNull();
    expect(sum(legs ?? [])).toBe(345);
    for (const leg of legs ?? []) expect(leg).toBeGreaterThanOrEqual(100);
  });

  it('refuses amounts that cannot cover the minimum per leg', () => {
    expect(splitCents(299, [34, 33, 33], 100)).toBeNull();
    expect(splitCents(300, [34, 33, 33], 100)).toEqual([100, 100, 100]);
    expect(splitCents(0, [100], 100)).toBeNull();
    expect(splitCents(100, [], 100)).toBeNull();
  });
});

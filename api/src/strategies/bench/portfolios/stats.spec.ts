import { blockBootstrapMean, pairedComparison } from './stats';

const opts = {
  blockLength: 21,
  resamples: 500,
  seed: 7,
  confidence: 0.95,
  minPairedDays: 20,
  minBlocks: 2,
};
const days = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    new Date(Date.UTC(2031, 0, 6 + i)).toISOString().slice(0, 10),
  );

describe('paired uncertainty', () => {
  it('pairs by date, so a gap in one arm does not shift the other', () => {
    const dates = days(60);
    const a = dates.map((date, i) => ({ date, equity: 100 * 1.001 ** i }));
    // B misses every fifth day but has the same returns: no difference once paired.
    const b = a.filter((_, i) => i % 5 !== 3);
    const result = pairedComparison(a, b, opts);
    expect(result.status).toBe('ok');
    expect(result.pairedDays).toBe(b.length - 1);
    expect(Math.abs(result.meanDailyDiffBps ?? NaN)).toBeLessThan(1e-9);
  });

  it('gives no interval below the minimum sample', () => {
    const dates = days(10);
    const curve = dates.map((date, i) => ({ date, equity: 100 + i }));
    expect(pairedComparison(curve, curve, opts)).toMatchObject({
      status: 'insufficient_sample',
      ciDailyDiffBps: null,
    });
  });

  it('widens the interval for runs of correlated days that a one-day bootstrap would understate', () => {
    // Regimes: 30 days up, 30 days down, repeated. The mean is zero but the days are not independent.
    const xs = Array.from(
      { length: 360 },
      (_, i) => (Math.floor(i / 30) % 2 ? -1 : 1) / 1000,
    );
    const blocks = blockBootstrapMean(xs, {
      blockLength: 21,
      resamples: 1000,
      seed: 1,
      confidence: 0.95,
    });
    const single = blockBootstrapMean(xs, {
      blockLength: 1,
      resamples: 1000,
      seed: 1,
      confidence: 0.95,
    });
    expect(blocks.high - blocks.low).toBeGreaterThan(
      2 * (single.high - single.low),
    );
  });
});

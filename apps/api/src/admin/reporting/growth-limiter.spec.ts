import { GrowthLimiter } from './growth-limiter';

it('rejects overflow without resetting live IP limits and reuses expired slots', () => {
  const limiter = new GrowthLimiter();
  for (let i = 0; i < 60; i++) limiter.allow('busy', 0);
  for (let i = 1; i < 5000; i++) limiter.allow(String(i), 1);
  expect(limiter.allow('overflow', 2)).toBe(false);
  expect(limiter.allow('busy', 3)).toBe(false);
  expect(limiter.allow('1', 4)).toBe(true);
  expect(limiter.allow('overflow', 60_000)).toBe(true);
  expect(limiter.allow('busy', 60_000)).toBe(false);
  expect(limiter.allow('busy', 60_001)).toBe(true);
});

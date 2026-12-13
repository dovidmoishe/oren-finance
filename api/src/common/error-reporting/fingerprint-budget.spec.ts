import { FingerprintBudget } from './fingerprint-budget';

describe('FingerprintBudget', () => {
  // A failing loop must not spend the month's quota, but other errors and the
  // next window still get through.
  it('caps one key per window without blocking other keys', () => {
    let now = 0;
    const budget = new FingerprintBudget(2, 1_000, () => now);
    expect([1, 2, 3].map(() => budget.allow('loop'))).toEqual([
      true,
      true,
      false,
    ]);
    expect(budget.allow('other')).toBe(true);
    now = 1_000;
    expect(budget.allow('loop')).toBe(true);
  });

  it('stays bounded when many distinct keys arrive', () => {
    const budget = new FingerprintBudget(1, 60_000, () => 0, 3);
    for (const key of ['a', 'b', 'c', 'd']) budget.allow(key);
    // "a" was forgotten to make room, so it may send again.
    expect(budget.allow('a')).toBe(true);
    expect(budget.allow('d')).toBe(false);
  });
});

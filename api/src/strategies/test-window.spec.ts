import {
  completedSessions,
  InvalidTestWindowError,
  testPeriodOptions,
  testWindow,
} from './test-window';

describe('testWindow', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);

  it('counts presets back from the last completed close', () => {
    expect(testWindow(now, {})).toEqual(completedSessions(now, 10));
    expect(testWindow(now, { period: '3m' })).toHaveLength(63);
    expect(testWindow(now, { period: '1y' })).toHaveLength(252);
    expect(day(testWindow(now, { period: '1m' }).at(-1)!)).toBe('2026-12-09');
  });

  it('takes every trading day between custom dates, ending at the last close', () => {
    const w = testWindow(now, { from: '2026-11-23', to: '2026-12-31' });
    expect(day(w[0])).toBe('2026-11-23');
    expect(day(w.at(-1)!)).toBe('2026-12-09');
    // Thanksgiving (Nov 26) and weekends are skipped.
    expect(w.map(day)).not.toContain('2026-11-26');
    expect(w.map(day)).not.toContain('2026-11-28');
  });

  it('refuses windows it cannot test', () => {
    const bad = (from: string | null, to: string | null) => () =>
      testWindow(now, { from, to });
    expect(bad('2026-12-01', null)).toThrow(
      'Pick both a start and an end date',
    );
    expect(bad('2026-12-08', '2026-12-01')).toThrow(InvalidTestWindowError);
    expect(bad('2026-12-07', '2026-12-09')).toThrow(
      'Pick at least 5 trading days',
    );
    expect(bad('2024-01-02', '2026-12-09')).toThrow('Pick at most a year');
    expect(bad('2026-13-01', '2026-12-09')).toThrow('YYYY-MM-DD');
    // Real calendar days only: JavaScript would move these into March.
    expect(bad('2026-02-30', '2026-03-13')).toThrow('a real date');
    expect(bad('2026-02-02', '2026-02-29')).toThrow('a real date');
  });
});

describe('testPeriodOptions', () => {
  it('serves every preset with its session count and the custom bounds', () => {
    expect(testPeriodOptions()).toEqual({
      periods: [
        { id: '2w', unit: 'week', count: 2, sessions: 10 },
        { id: '1m', unit: 'month', count: 1, sessions: 21 },
        { id: '3m', unit: 'month', count: 3, sessions: 63 },
        { id: '6m', unit: 'month', count: 6, sessions: 126 },
        { id: '1y', unit: 'year', count: 1, sessions: 252 },
      ],
      defaultPeriod: '2w',
      customSessions: { min: 5, max: 252 },
    });
  });
});

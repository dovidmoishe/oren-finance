import { holderRead, type HolderDay } from './holder-read';

const NOW = Date.parse('2026-12-11T12:00:00Z');

function day(
  date: string,
  holderCount: number,
  extra: Partial<HolderDay> = {},
): HolderDay {
  return {
    day: date,
    source: 'holders_chart',
    holderCount,
    top10Pct: null,
    rank11to20Pct: null,
    rank21to40Pct: null,
    restPct: null,
    sourceUpdatedAt: new Date(`${date}T00:00:00Z`),
    ...extra,
  };
}

const today = (count: number) =>
  day('2026-12-11', count, {
    source: 'token_info',
    top10Pct: 65.3702,
    rank11to20Pct: 14.5416,
    rank21to40Pct: 4.8173,
    restPct: 15.2709,
    sourceUpdatedAt: new Date('2026-12-11T10:40:35Z'),
  });

describe('holderRead', () => {
  it('returns null without stored days', () => {
    expect(holderRead([], NOW)).toBeNull();
  });

  it('computes 7- and 30-day growth from the stored counts', () => {
    const read = holderRead(
      [day('2026-11-11', 200_000), day('2026-12-04', 230_000), today(238_591)],
      NOW,
    );
    expect(read).toEqual({
      holderCount: 238_591,
      holderGrowth7dPct: 3.74,
      holderGrowth30dPct: 19.3,
      distribution: {
        top10Pct: 65.37,
        rank11to20Pct: 14.54,
        rank21to40Pct: 4.82,
        restPct: 15.27,
      },
      asOfDay: '2026-12-11',
      sourceUpdatedAt: '2026-12-11T10:40:35.000Z',
      dataQuality: 'ok',
    });
  });

  it('does not report nine days as a week or 33 days as a month', () => {
    const read = holderRead(
      [day('2026-12-02', 100), day('2026-11-08', 50), today(110)],
      NOW,
    );
    expect(read?.holderGrowth7dPct).toBeNull();
    expect(read?.holderGrowth30dPct).toBeNull();
  });

  it('never uses a baseline after the target or too far before it', () => {
    const read = holderRead(
      [day('2026-12-05', 100), day('2026-11-01', 50), today(110)],
      NOW,
    );
    expect(read?.holderGrowth7dPct).toBeNull();
    expect(read?.holderGrowth30dPct).toBeNull();
    expect(read?.dataQuality).toBe('partial');
  });

  it('is partial with only chart days, and stale when the latest is old', () => {
    const chartOnly = holderRead(
      [
        { ...today(90), day: '2026-11-11' },
        day('2026-12-04', 95),
        day('2026-12-11', 100),
      ],
      NOW,
    );
    expect(chartOnly?.distribution).toBeNull();
    expect(chartOnly?.dataQuality).toBe('partial');

    const old = holderRead([day('2026-12-01', 100)], NOW);
    expect(old?.dataQuality).toBe('stale');
  });

  it('skips a zero baseline instead of dividing by it', () => {
    const read = holderRead([day('2026-12-04', 0), today(10)], NOW);
    expect(read?.holderGrowth7dPct).toBeNull();
  });
});

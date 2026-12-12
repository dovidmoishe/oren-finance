import { holderStudy } from '../strategies/holder-study';
import { sessionCandles } from '../paper/backtest';
import { alignHolders } from '../strategies/holder-history';
import { catalogBatch } from './holders.worker';
import { investorSignals, type RankedHolder } from './investor-signals';
import { parseTokenHolders } from '../coingecko/holder-data';

it('covers a cold 421-stock catalog in four bounded passes even if the catalog order changes', () => {
  const ids = Array.from({ length: 421 }, (_, i) => String(i));
  const batches = [0, 1, 2, 3].map((slot) =>
    catalogBatch(ids.reverse(), slot * 21600000),
  );
  expect(batches.every((b) => b.length <= 200)).toBe(true);
  expect(batches.flat().sort()).toEqual(ids.sort());
});

it('suppresses unknown custody and ignores disappearing ranks when calculating matched flow', () => {
  const prior: RankedHolder[] = Array.from({ length: 40 }, (_, i) => ({
    address: String(i),
    amount: '10',
    pct: 1,
    class: 'investor',
  }));
  const now = prior.map((r) => ({ ...r }));
  now[0].class = 'unknown';
  expect(investorSignals(now, prior)).toBeNull();
  now[0].class = 'pool';
  now[1].amount = '20';
  now[2].address = 'new';
  expect(investorSignals(now, prior)).toMatchObject({
    matched: 38,
    whaleBreadth: 1,
    whaleNetFlowPct: 0.5,
  });
  expect(investorSignals(now, [])).toMatchObject({ whaleNetFlowPct: null });
});

it('never displays empty or impossible supply shares as a real distribution', () => {
  for (const invalid of ['', ' ', 101, -1, '0x20']) {
    const holders = {
      count: 2,
      distribution_percentage: {
        top_10: invalid,
        '11_20': 50,
        '21_40': 30,
        rest: 20,
      },
    };
    expect(
      parseTokenHolders({ data: { attributes: { holders } } })?.top10Pct,
    ).toBeUndefined();
  }
});

it('keeps future, same-session and stale observations out of strategy inputs', () => {
  const day = 86400000;
  const history = [
    {
      fetchedAt: 2 * day,
      count: 30,
      growth30dPct: null,
      whaleNetFlowPct: null,
      investorTop10Pct: null,
    },
  ];
  expect(alignHolders([day, 2 * day, 3 * day, 5 * day], history).count).toEqual(
    [null, null, 30, null],
  );
});

it('refuses short research windows and never substitutes zero for unknown whale activity', () => {
  const start = Date.UTC(2026, 0, 1),
    day = 86400000;
  const history = Array.from({ length: 150 }, (_, i) => ({
    fetchedAt: start + i * day,
    count: i + 1,
    growth30dPct: 1,
    whaleNetFlowPct: null,
    investorTop10Pct: null,
  }));
  const asset = {
    ticker: 'NVDA',
    asset: 'NVDA',
    roundTripBps: 10,
    ...sessionCandles(
      history.map(({ fetchedAt }, i) => ({
        date: new Date(fetchedAt).toISOString(),
        open: 100 + i,
        close: 100 + i,
        high: 100 + i,
        low: 100 + i,
      })),
    ),
  };
  expect(holderStudy(asset, history.slice(0, 30)).ready).toBe(false);
  const result = holderStudy(asset, history);
  expect(result.results?.map((r) => r.available)).toEqual([
    true,
    true,
    false,
    false,
  ]);
  expect(result.results?.[0].fills).toBeGreaterThan(0);
});

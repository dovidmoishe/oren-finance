import { renderBriefEmail } from './brief-email';
import { calculatePnl } from './brief-math';
import { priceBriefLots } from './brief-valuation';

const observed = new Date('2026-12-12T07:03:00Z');
const bar = {
  timestamp: new Date('2026-12-12T06:00:00Z'),
  assetId: 'nvidia',
  open: 120,
  high: 129,
  low: 119,
  close: 125,
  volume: 42,
};
const lot = { assetId: 'nvidia', ticker: 'NVDA', amount: 2, units: '200' };

it('recovers daily P&L for two missing quotes while preserving the live variant', async () => {
  const tokens = {
    getMarketSnapshots: () =>
      Promise.resolve([
        { mint: 'live', price: 123, priceUpdatedAt: new Date().toISOString() },
        { mint: 'stale', price: 500, priceUpdatedAt: '2020-01-01T00:00:00Z' },
      ]),
    getOHLCV: (
      _asset: string,
      options?: { mint?: string; start?: Date; end?: Date },
    ) => {
      if (
        +observed < Number(options?.end) ||
        Number(options?.start) !== +bar.timestamp
      )
        return Promise.resolve([]);
      if (options?.mint === 'stale') return Promise.resolve([bar]);
      if (options?.mint === 'missing')
        return Promise.resolve([{ ...bar, close: 124 }]);
      return Promise.resolve([]);
    },
  };
  const remaining = { 'tokens-snapshots': 1, 'tokens-brief-history': 2 };
  const priced = await priceBriefLots(
    { live: { ...lot }, stale: { ...lot }, missing: { ...lot } },
    observed,
    tokens,
    (scope) => Promise.resolve(remaining[scope]-- > 0),
    Infinity,
  );
  const close = { ...priced, accounts: [] };
  const pnl = calculatePnl({ ...close, value: 740 }, close, new Map(), 0n);
  expect(pnl).toBe(4);
  const mail = renderBriefEmail(
    {
      date: '2026-12-12',
      moves: [],
      stories: [],
      value: priced.value,
      usedHourlyClose: priced.usedHourlyClose,
      pnl,
    },
    'https://example.com/settings',
    'https://example.com/stop',
  );
  for (const body of [mail.html, mail.text]) {
    expect(body).toContain('hourly close');
    expect(body).toContain('$4.00');
  }
});

it.each([
  ['old', [{ ...bar, timestamp: new Date('2026-12-12T05:00:00Z') }]],
  ['in progress', [{ ...bar, timestamp: new Date('2026-12-12T07:00:00Z') }]],
  ['no trades', [{ ...bar, volume: 0 }]],
  ['invalid close', [{ ...bar, close: 999 }]],
  ['ambiguous', [bar, bar]],
  ['missing', []],
] as const)('withholds performance for a %s hourly bar', async (_, bars) => {
  const priced = await priceBriefLots(
    { x: { ...lot } },
    observed,
    {
      getMarketSnapshots: () => Promise.resolve([{ mint: 'x', price: 120 }]),
      getOHLCV: () => Promise.resolve([...bars]),
    },
    () => Promise.resolve(true),
    Infinity,
  );
  expect(priced.value).toBe(240);
  expect(priced.reliable).toBe(false);
});

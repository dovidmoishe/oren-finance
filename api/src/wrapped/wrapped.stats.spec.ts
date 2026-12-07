import type { Position } from '../../types/position';
import type { WrappedStock } from '../../types/wrapped';
import {
  computeStats,
  safeTimeZone,
  topHoldings,
  type StockTrade,
} from './wrapped.stats';

const AAPL: WrappedStock = {
  assetId: 'aapl',
  ticker: 'AAPL',
  name: 'Apple',
  logo: 'https://l/aapl.png',
};
const TSLA: WrappedStock = { assetId: 'tsla', ticker: 'TSLA', name: 'Tesla' };
const NVDA: WrappedStock = { assetId: 'nvda', ticker: 'NVDA', name: 'NVIDIA' };
const SPY: WrappedStock = {
  assetId: 'spy',
  ticker: 'SPY',
  name: 'SPDR S&P 500',
};

let seq = 0;
function trade(
  stock: WrappedStock,
  iso: string,
  overrides: Partial<StockTrade> = {},
): StockTrade {
  seq += 1;
  return {
    signature: `sig${String(seq).padStart(4, '0')}`,
    at: Date.parse(iso),
    mint: `${stock.ticker}x`,
    side: 'buy',
    usd: null,
    txUsd: null,
    quantity: 1,
    sol: null,
    stock,
    ...overrides,
  };
}

const base = {
  kind: 'stocks' as const,
  year: 2026,
  timeZone: 'UTC',
  holdings: [],
  partial: false,
};

describe('computeStats', () => {
  it('counts trades, sides, stocks and active days', () => {
    const { stats } = computeStats(
      [
        trade(AAPL, '2026-03-02T15:00:00Z'),
        trade(AAPL, '2026-03-02T16:00:00Z', { side: 'sell' }),
        trade(TSLA, '2026-04-10T15:00:00Z'),
      ],
      base,
    );
    expect(stats).toMatchObject({
      kind: 'stocks',
      year: 2026,
      trades: 3,
      buys: 2,
      sells: 1,
      stocks: 2,
      activeDays: 2,
      partial: false,
      holdings: [],
    });
  });

  it('ranks top stocks by trades, then by the most recent trade', () => {
    const { stats } = computeStats(
      [
        trade(AAPL, '2026-01-05T15:00:00Z'),
        trade(AAPL, '2026-01-06T15:00:00Z'),
        trade(TSLA, '2026-02-01T15:00:00Z'),
        trade(NVDA, '2026-03-01T15:00:00Z'),
        trade(SPY, '2026-01-20T15:00:00Z'),
      ],
      base,
    );
    expect(stats.topStocks).toEqual([
      { ...AAPL, trades: 2 },
      { ...NVDA, trades: 1 },
      { ...TSLA, trades: 1 },
    ]);
  });

  it('groups variants of one stock by asset id', () => {
    const { stats } = computeStats(
      [
        trade(AAPL, '2026-01-05T15:00:00Z', { mint: 'AAPLx' }),
        trade(AAPL, '2026-01-06T15:00:00Z', { mint: 'AAPLon' }),
      ],
      base,
    );
    expect(stats.stocks).toBe(1);
    expect(stats.topStocks).toEqual([{ ...AAPL, trades: 2 }]);
  });

  it('picks the first trade by time, whatever order trades arrive in', () => {
    const later = trade(TSLA, '2026-05-01T15:00:00Z');
    const first = trade(AAPL, '2026-02-01T15:00:00Z', { side: 'sell' });
    const { stats } = computeStats([later, first], base);
    expect(stats.firstTrade).toEqual({
      ...AAPL,
      side: 'sell',
      // The day only, at noon UTC: no exact time on a public card.
      at: '2026-02-01T12:00:00.000Z',
    });
  });

  it('dates public moments by the owner’s own calendar day', () => {
    // 03:00 UTC on Feb 1 is still Jan 31 in New York.
    const late = trade(AAPL, '2026-02-01T03:00:00Z');
    const { stats } = computeStats([late], {
      ...base,
      timeZone: 'America/New_York',
    });
    expect(stats.firstTrade?.at).toBe('2026-01-31T12:00:00.000Z');
  });

  it('keeps the biggest trade’s amount private and omits it without dollar values', () => {
    const result = computeStats(
      [
        trade(AAPL, '2026-02-01T15:00:00Z', { usd: 120, txUsd: 120 }),
        trade(TSLA, '2026-03-01T15:00:00Z', { usd: 480.5, txUsd: 480.5 }),
        trade(NVDA, '2026-04-01T15:00:00Z', { usd: 480.5, txUsd: 480.5 }),
      ],
      base,
    );
    expect(result.stats.biggestTrade).toEqual({
      ...TSLA,
      side: 'buy',
      at: '2026-03-01T12:00:00.000Z',
    });
    expect(JSON.stringify(result.stats)).not.toContain('480');
    expect(result.private).toMatchObject({
      volumeUsd: 1081,
      biggestTradeUsd: 480.5,
    });

    const none = computeStats([trade(AAPL, '2026-02-01T15:00:00Z')], base);
    expect(none.stats.biggestTrade).toBeUndefined();
    expect(none.private).toEqual({
      volumeUsd: null,
      biggestTradeUsd: null,
      pnl: null,
      plays: [],
    });
  });

  it('counts a basket’s USDC once in volume', () => {
    const { private: amounts } = computeStats(
      [
        trade(AAPL, '2026-02-01T15:00:00Z', {
          signature: 'basket',
          txUsd: 100,
        }),
        trade(TSLA, '2026-02-01T15:00:00Z', {
          signature: 'basket',
          txUsd: 100,
        }),
        trade(NVDA, '2026-02-02T15:00:00Z', { usd: 10.25, txUsd: 10.25 }),
      ],
      base,
    );
    expect(amounts).toMatchObject({
      volumeUsd: 110.25,
      biggestTradeUsd: 10.25,
    });
  });

  it('finds the busiest month in the owner’s time zone, later month on a tie', () => {
    const trades = [
      trade(AAPL, '2026-03-31T23:30:00Z'), // March in UTC, March in New York
      trade(AAPL, '2026-04-01T02:00:00Z'), // April in UTC, March in New York
      trade(AAPL, '2026-04-10T15:00:00Z'),
    ];
    expect(computeStats(trades, base).stats.busiestMonth).toEqual({
      month: 4,
      trades: 2,
    });
    expect(
      computeStats(trades, { ...base, timeZone: 'America/New_York' }).stats
        .busiestMonth,
    ).toEqual({ month: 3, trades: 2 });
    expect(
      computeStats(
        [
          trade(AAPL, '2026-01-10T15:00:00Z'),
          trade(AAPL, '2026-06-10T15:00:00Z'),
        ],
        base,
      ).stats.busiestMonth,
    ).toEqual({ month: 6, trades: 1 });
  });

  it('counts trades per month and per hour in the owner’s time zone', () => {
    const trades = [
      trade(AAPL, '2026-03-31T23:30:00Z'), // March 31, 19:30 in New York
      trade(AAPL, '2026-04-01T02:00:00Z'), // March 31, 22:00 in New York
      trade(AAPL, '2026-04-10T15:00:00Z'), // April 10, 11:00 in New York
    ];
    const utc = computeStats(trades, base).stats;
    expect(utc.monthly).toHaveLength(12);
    expect(utc.monthly?.[2]).toBe(1);
    expect(utc.monthly?.[3]).toBe(2);
    expect(utc.hourly).toHaveLength(24);
    expect(utc.hourly?.[23]).toBe(1);
    expect(utc.hourly?.[2]).toBe(1);
    expect(utc.hourly?.[15]).toBe(1);

    const ny = computeStats(trades, {
      ...base,
      timeZone: 'America/New_York',
    }).stats;
    expect(ny.monthly?.slice(2, 4)).toEqual([2, 1]);
    expect(ny.hourly?.[19]).toBe(1);
    expect(ny.hourly?.[22]).toBe(1);
    expect(ny.hourly?.[11]).toBe(1);
    expect(ny.hourly?.reduce((a, b) => a + b, 0)).toBe(3);
    // March 31, 2026 is a Tuesday and April 10 a Friday.
    expect(ny.weekly).toEqual([0, 2, 0, 0, 1, 0, 0]);
  });

  it('measures weekend, night and active days in the owner’s time zone', () => {
    const trades = [
      trade(AAPL, '2026-03-07T03:00:00Z'), // Sat 03:00 UTC; Fri 22:00 in New York
      trade(AAPL, '2026-03-09T09:00:00Z'), // Mon 09:00 UTC; Mon 05:00 in New York
      trade(AAPL, '2026-03-09T12:00:00Z'), // Mon 12:00 UTC; Mon 08:00 in New York
      trade(AAPL, '2026-03-10T15:00:00Z'),
    ];
    expect(computeStats(trades, base).stats).toMatchObject({
      weekendShare: 0.25,
      nightShare: 0.25,
      activeDays: 3,
    });
    expect(
      computeStats(trades, { ...base, timeZone: 'America/New_York' }).stats,
    ).toMatchObject({ weekendShare: 0, nightShare: 0.25, activeDays: 3 });
    expect(
      computeStats(trades, { ...base, timeZone: 'Asia/Tokyo' }).stats,
    ).toMatchObject({ weekendShare: 0.25, nightShare: 0.25 });
  });

  it('rounds shares to three places', () => {
    const { stats } = computeStats(
      [
        trade(AAPL, '2026-03-07T15:00:00Z'),
        trade(AAPL, '2026-03-09T15:00:00Z'),
        trade(AAPL, '2026-03-10T15:00:00Z'),
      ],
      base,
    );
    expect(stats.weekendShare).toBe(0.333);
  });

  it('is deterministic and passes holdings and partial through', () => {
    const holdings = [{ ...AAPL, share: 1 }];
    const trades = [
      trade(TSLA, '2026-02-01T15:00:00Z', { side: 'sell' }),
      trade(AAPL, '2026-01-01T15:00:00Z'),
    ];
    const once = computeStats(trades, { ...base, holdings, partial: true });
    const again = computeStats([...trades].reverse(), {
      ...base,
      holdings,
      partial: true,
    });
    expect(again).toEqual(once);
    expect(once.stats.holdings).toEqual(holdings);
    expect(once.stats.partial).toBe(true);
  });

  it('falls back to UTC for an unknown time zone', () => {
    const trades = [trade(AAPL, '2026-03-07T03:00:00Z')];
    expect(
      computeStats(trades, { ...base, timeZone: 'Mars/Olympus' }).stats,
    ).toEqual(computeStats(trades, base).stats);
  });
});

describe('safeTimeZone', () => {
  it('keeps real IANA zones and falls back to UTC otherwise', () => {
    expect(safeTimeZone('Europe/London')).toBe('Europe/London');
    expect(safeTimeZone(' Asia/Tokyo ')).toBe('Asia/Tokyo');
    for (const value of ['Mars/Olympus', '', 42, undefined, 'x'.repeat(65)])
      expect(safeTimeZone(value)).toBe('UTC');
  });
});

describe('topHoldings', () => {
  const position = (stock: WrappedStock, valueUsd: number) =>
    ({ ...stock, valueUsd, quantity: 1, currentPrice: valueUsd }) as Position;

  it('returns up to three stocks by value as shares of the stock total', () => {
    expect(
      topHoldings([
        position(TSLA, 100),
        position(AAPL, 500),
        position(NVDA, 300),
        position(SPY, 100),
        position({ ...SPY, assetId: 'dust', ticker: 'DUST' }, 0),
      ]),
    ).toEqual([
      { ...AAPL, share: 0.5 },
      { ...NVDA, share: 0.3 },
      { ...SPY, share: 0.1 },
    ]);
    expect(topHoldings([])).toEqual([]);
  });
});

describe('computeStats for crypto', () => {
  it('tags the kind and leaves holdings out', () => {
    const holding = { ...AAPL, share: 1 };
    const { stats } = computeStats([trade(AAPL, '2026-03-02T15:00:00Z')], {
      ...base,
      kind: 'crypto',
      holdings: [holding],
    });
    expect(stats.kind).toBe('crypto');
    expect(stats.holdings).toEqual([]);
  });
});

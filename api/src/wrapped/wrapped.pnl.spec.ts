import type { WrappedStock } from '../../types/wrapped';
import {
  BLUE_CHIP_MINTS,
  heldAssets,
  holdMetrics,
  persona,
  pickPlays,
  positions,
  summarizePnl,
  tradeUsd,
  type PersonaInput,
  type Position,
} from './wrapped.pnl';
import type { StockTrade } from './wrapped.stats';
import { WSOL_MINT } from './wrapped.trades';

const DAY = 86_400_000;
const T0 = Date.parse('2026-01-05T12:00:00Z');
const AAPL: WrappedStock = { assetId: 'aapl', ticker: 'AAPL', name: 'Apple' };
const TSLA: WrappedStock = { assetId: 'tsla', ticker: 'TSLA', name: 'Tesla' };
const BONK: WrappedStock = {
  assetId: 'bonkMint',
  ticker: 'BONK',
  name: 'Bonk',
};
const JUP: WrappedStock = {
  assetId: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  ticker: 'JUP',
  name: 'Jupiter',
};

let seq = 0;
function trade(
  stock: WrappedStock,
  day: number,
  side: 'buy' | 'sell',
  quantity: number,
  usd: number | null,
  overrides: Partial<StockTrade> = {},
): StockTrade {
  seq += 1;
  return {
    signature: `sig${String(seq).padStart(4, '0')}`,
    at: T0 + day * DAY,
    mint: `${stock.ticker}x`,
    side,
    usd,
    txUsd: usd,
    quantity,
    sol: null,
    stock,
    ...overrides,
  };
}

describe('tradeUsd', () => {
  it('uses the stablecoin side, else the SOL side at that time’s price', () => {
    const at = T0;
    expect(tradeUsd({ usd: 12, sol: 0.5, at })).toBe(12);
    expect(tradeUsd({ usd: null, sol: 0.5, at }, () => 200)).toBe(100);
    expect(tradeUsd({ usd: null, sol: 0.5, at })).toBeNull();
    expect(tradeUsd({ usd: null, sol: 0.5, at }, () => null)).toBeNull();
    expect(tradeUsd({ usd: null, sol: null, at }, () => 200)).toBeNull();
  });
});

describe('positions (weighted average cost)', () => {
  it('averages buys and realizes a partial sell against the average', () => {
    const { positions: all, priced } = positions(
      [
        trade(AAPL, 0, 'buy', 10, 100), // $10 each
        trade(AAPL, 1, 'buy', 10, 300), // $30 each → average $20
        trade(AAPL, 2, 'sell', 5, 175), // $35 each → +$15 × 5
      ],
      { currentPrice: new Map([['aapl', 40]]) },
    );
    expect(priced).toBe(3);
    expect(all).toEqual([
      expect.objectContaining({
        open: true,
        costUsd: 400,
        realizedUsd: 75,
        // 15 left at $40 against $300 of remaining cost.
        unrealizedUsd: 300,
        valued: true,
        lastSellAt: T0 + 2 * DAY,
      }),
    ]);
  });

  it('orders trades in the same second by their place in history, not signature', () => {
    // Bought then sold within one second; the sell's signature sorts first.
    const { positions: all } = positions(
      [
        trade(AAPL, 0, 'sell', 10, 150, { signature: 'aaa', order: 2 }),
        trade(AAPL, 0, 'buy', 10, 100, { signature: 'zzz', order: 1 }),
      ],
      { currentPrice: new Map() },
    );
    expect(all).toEqual([
      expect.objectContaining({ open: false, costUsd: 100, realizedUsd: 50 }),
    ]);
  });

  it('lets an unpriced sale close a position without inventing profit', () => {
    const { positions: all, priced } = positions(
      [
        trade(AAPL, 0, 'buy', 10, 100),
        trade(AAPL, 1, 'sell', 10, null), // no price known: closes, realizes nothing
        trade(AAPL, 2, 'buy', 10, 200),
        trade(AAPL, 3, 'sell', 10, 300),
      ],
      { currentPrice: new Map() },
    );
    expect(priced).toBe(3);
    // Only the second round trip is priced end to end: +$100.
    expect(all[0]).toMatchObject({ open: false, realizedUsd: 100 });
  });

  it('sells unknown-cost units in proportion and realizes only the known part', () => {
    const { positions: all } = positions(
      [
        trade(AAPL, 0, 'buy', 10, 100), // $10 each
        trade(AAPL, 1, 'buy', 10, null), // cost unknown
        trade(AAPL, 2, 'sell', 10, 200), // $20 each: 5 known, 5 unknown
      ],
      { currentPrice: new Map([['aapl', 20]]) },
    );
    expect(all[0]).toMatchObject({
      open: true,
      realizedUsd: 50, // 5 × ($20 − $10)
      unrealizedUsd: 50, // 5 known left, $20 now against $10
    });
  });

  it('realizes only the part of a sell it has a cost for', () => {
    const { positions: all } = positions(
      [
        trade(AAPL, 0, 'buy', 2, 20),
        // Sells 10, but only 2 were bought here; the rest arrived by transfer.
        trade(AAPL, 3, 'sell', 10, 150),
      ],
      { currentPrice: new Map() },
    );
    expect(all[0]).toMatchObject({
      open: false,
      realizedUsd: 10,
      unrealizedUsd: 0,
    });
  });

  it('skips sells with no basis and assets never bought', () => {
    const { positions: all } = positions([trade(TSLA, 0, 'sell', 3, 90)], {
      currentPrice: new Map(),
    });
    expect(all).toEqual([]);
  });

  it('leaves unpriced trades out and prices SOL-paid ones with history', () => {
    const { positions: all, priced } = positions(
      [
        trade(BONK, 0, 'buy', 1000, null, { sol: 1 }),
        trade(BONK, 1, 'sell', 1000, null, { sol: 2 }),
        trade(BONK, 2, 'buy', 50, null),
      ],
      { currentPrice: new Map(), solUsdAt: () => 100 },
    );
    expect(priced).toBe(2);
    expect(all[0]).toMatchObject({
      costUsd: 100,
      realizedUsd: 100,
      open: false,
    });
  });

  it('values what is still held at zero gain when there is no current price', () => {
    const { positions: all } = positions([trade(AAPL, 0, 'buy', 1, 50)], {
      currentPrice: new Map(),
    });
    expect(all[0]).toMatchObject({
      open: true,
      unrealizedUsd: 0,
      valued: false,
    });
  });
});

describe('summarizePnl', () => {
  const position = (overrides: Partial<Position>): Position => ({
    stock: AAPL,
    firstBuyAt: T0,
    open: false,
    costUsd: 100,
    realizedUsd: 0,
    unrealizedUsd: 0,
    valued: true,
    ...overrides,
  });

  it('adds up realized and unrealized and divides by what was spent', () => {
    expect(
      summarizePnl(
        [
          position({ costUsd: 100, realizedUsd: 30 }),
          position({
            costUsd: 300,
            realizedUsd: -10,
            unrealizedUsd: 40,
            open: true,
          }),
        ],
        9,
        10,
      ),
    ).toEqual({
      method: 'average_cost',
      realizedUsd: 20,
      unrealizedUsd: 40,
      totalUsd: 60,
      costUsd: 400,
      returnPct: 0.15,
      coverage: 0.9,
    });
  });

  it('is null when under half the trades could be priced', () => {
    expect(summarizePnl([position({})], 4, 10)).toBeNull();
    expect(summarizePnl([], 0, 0)).toBeNull();
    expect(summarizePnl([position({})], 5, 10)).not.toBeNull();
  });
});

describe('holdMetrics', () => {
  it('matches sells to buys first in, first out, median weighted by quantity', () => {
    const result = holdMetrics([
      trade(AAPL, 0, 'buy', 1, 10),
      trade(AAPL, 10, 'buy', 3, 30),
      // 1 held 20 days, 3 held 10 days → weighted median 10.
      trade(AAPL, 20, 'sell', 4, 60),
      trade(TSLA, 0, 'buy', 1, 10),
    ]);
    expect(result).toEqual({ medianHoldDays: 10, roundTrips: 1 });
  });

  it('has no median without sells, and ignores sells with no earlier buy', () => {
    expect(holdMetrics([trade(AAPL, 0, 'buy', 1, 10)])).toEqual({
      medianHoldDays: null,
      roundTrips: 0,
    });
    expect(holdMetrics([trade(AAPL, 3, 'sell', 1, 10)])).toEqual({
      medianHoldDays: null,
      roundTrips: 0,
    });
  });
});

describe('heldAssets', () => {
  it('lists only assets bought more than sold', () => {
    expect(
      heldAssets([
        trade(AAPL, 0, 'buy', 2, 20),
        trade(AAPL, 1, 'sell', 1, 10),
        trade(TSLA, 0, 'buy', 1, 10),
        trade(TSLA, 1, 'sell', 1, 10),
      ]),
    ).toEqual(['aapl']);
  });

  it('keeps a position reopened after selling shares from before the year', () => {
    expect(
      heldAssets([
        trade(AAPL, 0, 'sell', 10, 100),
        trade(AAPL, 1, 'buy', 5, 100),
      ]),
    ).toEqual(['aapl']);
  });
});

describe('pickPlays', () => {
  const NOW = T0 + 100 * DAY;
  const position = (
    stock: WrappedStock,
    overrides: Partial<Position>,
  ): Position => ({
    stock,
    firstBuyAt: T0,
    lastSellAt: T0 + DAY,
    open: false,
    costUsd: 100,
    realizedUsd: 0,
    unrealizedUsd: 0,
    valued: true,
    ...overrides,
  });

  it('picks one of each from positions with a known outcome', () => {
    const plays = pickPlays(
      [
        // Best return, but under $10 of cost: not a best call.
        position(TSLA, { costUsd: 5, realizedUsd: 50 }),
        position(AAPL, { costUsd: 200, realizedUsd: 100 }),
        // Small-cap, held a day, big swing: the degen play.
        position(BONK, { costUsd: 400, realizedUsd: 600 }),
        // Long hold, still open and up: the investment.
        position(JUP, { open: true, lastSellAt: undefined, unrealizedUsd: 20 }),
        position(
          { ...AAPL, assetId: 'loss', ticker: 'LOSS' },
          { realizedUsd: -40 },
        ),
        // No current price for what's held: left out.
        position(
          { ...AAPL, assetId: 'x', ticker: 'X' },
          { open: true, valued: false, realizedUsd: 900 },
        ),
      ],
      'crypto',
      NOW,
    );
    expect(plays.map((play) => [play.play, play.ticker])).toEqual([
      ['best_call', 'BONK'],
      ['degen', 'BONK'],
      ['investment', 'JUP'],
      ['worst', 'LOSS'],
    ]);
    expect(plays[0]).toMatchObject({
      costUsd: 400,
      pnlUsd: 600,
      returnPct: 1.5,
      holdDays: 1,
      open: false,
    });
    expect(plays[0].soldAt).toBe(new Date(T0 + DAY).toISOString());
    expect(plays[2]).toMatchObject({ open: true, holdDays: 100 });
    expect(plays[2].soldAt).toBeUndefined();
  });

  it('dates plays by calendar day only, never the exact time', () => {
    const [play] = pickPlays(
      [
        {
          stock: { assetId: 'aapl', ticker: 'AAPL', name: 'Apple' },
          firstBuyAt: Date.parse('2026-03-04T02:22:31Z'),
          lastSellAt: Date.parse('2026-03-20T18:01:02Z'),
          open: false,
          costUsd: 100,
          realizedUsd: 50,
          unrealizedUsd: 0,
          valued: true,
        },
      ],
      'stocks',
      NOW,
      // New York: the buy was still March 3 there.
      (at) =>
        `${new Date(at - 5 * 3_600_000).toISOString().slice(0, 10)}T12:00:00.000Z`,
    );
    expect(play).toMatchObject({
      boughtAt: '2026-03-03T12:00:00.000Z',
      soldAt: '2026-03-20T12:00:00.000Z',
    });
  });

  it('has no degen play for stocks and skips small losses', () => {
    const plays = pickPlays(
      [
        position(BONK, { costUsd: 400, realizedUsd: 600 }),
        position(TSLA, { realizedUsd: -4 }),
      ],
      'stocks',
      NOW,
    );
    expect(plays.map((play) => play.play)).toEqual(['best_call', 'investment']);
  });

  it('never calls a blue chip a degen play', () => {
    expect(BLUE_CHIP_MINTS.has(WSOL_MINT)).toBe(true);
    const plays = pickPlays(
      [position(JUP, { realizedUsd: -50 })],
      'crypto',
      NOW,
    );
    expect(plays.map((play) => play.play)).toEqual(['worst']);
  });
});

describe('persona', () => {
  const base: PersonaInput = {
    kind: 'stocks',
    trades: 40,
    sells: 20,
    assets: 5,
    topAssetTrades: 10,
    medianHoldDays: 100,
    roundTrips: 1,
    buyMonths: 2,
    smallCaps: 0,
  };

  it('applies the rules in order, first fit wins', () => {
    expect(persona({ ...base, trades: 4 })).toBe('explorer');
    expect(
      persona({ ...base, kind: 'crypto', smallCaps: 12, medianHoldDays: 2 }),
    ).toBe('degen');
    expect(
      persona({
        ...base,
        kind: 'crypto',
        smallCaps: 12,
        medianHoldDays: null,
        sells: 0,
      }),
    ).toBe('degen');
    expect(persona({ ...base, medianHoldDays: 0.4, roundTrips: 3 })).toBe(
      'day_trader',
    );
    expect(persona({ ...base, sells: 4, medianHoldDays: 60 })).toBe(
      'diamond_hands',
    );
    expect(persona({ ...base, sells: 0, medianHoldDays: null })).toBe(
      'diamond_hands',
    );
    expect(persona({ ...base, topAssetTrades: 24 })).toBe('conviction');
    expect(
      persona({ ...base, sells: 8, medianHoldDays: 50, buyMonths: 4 }),
    ).toBe('stacker');
    expect(persona({ ...base, medianHoldDays: 12 })).toBe('swing_trader');
    expect(persona({ ...base, assets: 8 })).toBe('collector');
    expect(persona(base)).toBe('swing_trader');
    expect(
      persona({
        ...base,
        sells: 0,
        medianHoldDays: null,
        buyMonths: 1,
        assets: 3,
      }),
    ).toBe('diamond_hands');
  });

  it('needs a crypto view and many small caps to be a degen', () => {
    expect(
      persona({ ...base, smallCaps: 30, medianHoldDays: 0.5, roundTrips: 5 }),
    ).toBe('day_trader');
    expect(
      persona({ ...base, kind: 'crypto', smallCaps: 11, medianHoldDays: 2 }),
    ).toBe('swing_trader');
  });

  it('needs three round trips to be a day trader', () => {
    expect(persona({ ...base, medianHoldDays: 0.2, roundTrips: 2 })).not.toBe(
      'day_trader',
    );
  });
});

describe('positions with SOL legs and today’s balances', () => {
  const SOL = { assetId: WSOL_MINT, ticker: 'SOL', name: 'Solana' };
  const BONK = { assetId: 'BonkMint', ticker: 'BONK', name: 'Bonk' };
  const t0 = Date.UTC(2026, 0, 10);
  const pnlTrade = (overrides: Partial<StockTrade>): StockTrade => ({
    signature: `sig-${Math.random()}`,
    at: t0,
    mint: 'm',
    side: 'buy',
    usd: null,
    txUsd: null,
    quantity: 1,
    sol: null,
    stock: SOL,
    ...overrides,
  });

  it('sells the SOL spent on a token, so it does not stay open', () => {
    // $1000 USDC for 5 SOL at $200, then the 5 SOL for BONK, which goes to zero.
    const trades = [
      pnlTrade({
        mint: WSOL_MINT,
        stock: SOL,
        usd: 1000,
        txUsd: 1000,
        quantity: 5,
      }),
      pnlTrade({
        at: t0 + 1,
        mint: 'BonkMint',
        stock: BONK,
        quantity: 1_000_000,
        sol: 5,
      }),
    ];
    const solUsdAt = () => 200;
    const valued = positions(trades, {
      solUsdAt,
      currentPrice: new Map([
        [WSOL_MINT, 150],
        ['BonkMint', 0],
      ]),
      solLegs: true,
    });
    const pnl = summarizePnl(
      valued.positions,
      valued.priced,
      trades.length,
      valued.recycledUsd,
    );
    expect(pnl).toMatchObject({
      totalUsd: -1000,
      costUsd: 1000,
      returnPct: -1,
    });
    expect(
      valued.positions.find((p) => p.stock.assetId === WSOL_MINT)?.open,
    ).toBe(false);
  });

  it('values no more than the wallet holds today', () => {
    const trades = [
      pnlTrade({
        mint: 'BonkMint',
        stock: BONK,
        usd: 100,
        txUsd: 100,
        quantity: 10,
      }),
    ];
    const valued = positions(trades, {
      currentPrice: new Map([['BonkMint', 20]]),
      balances: new Map([['BonkMint', 4]]),
    });
    // 4 held × $20 − 40% of the $100 cost.
    expect(valued.positions[0].unrealizedUsd).toBe(40);
    const gone = positions(trades, {
      currentPrice: new Map([['BonkMint', 20]]),
      balances: new Map(),
    });
    expect(gone.positions[0]).toMatchObject({ open: false, unrealizedUsd: 0 });
  });
});

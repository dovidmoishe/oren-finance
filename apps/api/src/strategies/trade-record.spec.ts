import type { DecisionInputs } from '../../types/strategies';
import { paperBookSummary, tradeRecord, type FillEvent } from './trade-record';

/** 8-decimal tokens, so one share is 1e8 raw; USDC is 1e6 raw. */
const SHARE = 100_000_000n;
const USD = 1_000_000n;

const fill = (
  day: string,
  side: 'buy' | 'sell',
  asset: string,
  shares: bigint,
  usd: bigint,
  cause?: 'limit',
  extra: Record<string, unknown> = {},
): FillEvent => ({
  at: new Date(`${day}T21:00:00Z`),
  payload: {
    side,
    asset,
    quantityRaw: String(shares * SHARE),
    usdcRaw: String(usd * USD),
    ...(cause ? { cause } : {}),
    ...extra,
  },
});

const close = (
  asset: string,
  lastClose: number | null,
): DecisionInputs['prices'][number] => ({
  asset,
  role: 'asset',
  source: 'stock_feed',
  coingeckoId: null,
  mint: null,
  sessions: 200,
  lastSession: '2026-12-15',
  lastClose,
});

const position = (shares: bigint) => ({
  mint: 'mint',
  quantityRaw: String(shares * SHARE),
});

describe('tradeRecord', () => {
  it('prices a partial sale at average cost, with the fee older buys paid, and values what is left at the last close', () => {
    const record = tradeRecord({
      fills: [
        fill('2026-12-01', 'buy', 'QQQ', 10n, 1000n),
        fill('2026-12-03', 'buy', 'QQQ', 10n, 1200n),
        fill('2026-12-08', 'sell', 'QQQ', 10n, 1300n),
      ],
      complete: true,
      book: { positions: { QQQ: position(10n) } },
      refs: null,
      prices: [close('QQQ', 120)],
      limit: 20,
    });
    // Buys recorded without `feeUsdcRaw` paid a $0.01 fee: 20 shares cost
    // 2,200.02, half of that is 1,100.01.
    expect(record.trades[0]).toMatchObject({
      side: 'sell',
      shares: 10,
      usd: 1300,
      resultUsd: 199.99,
      resultPct: 18.2,
    });
    expect(record.trades.map((t) => t.at.slice(0, 10))).toEqual([
      '2026-12-08',
      '2026-12-03',
      '2026-12-01',
    ]);
    expect(record.realizedUsd).toBe(199.99);
    expect(record.holdings).toEqual([
      {
        asset: 'QQQ',
        shares: 10,
        costUsd: 1100.01,
        valueUsd: 1200,
        valuedAtSession: '2026-12-15',
        resultUsd: 99.99,
        resultPct: 9.1,
      },
    ]);
  });

  it('leaves results unknown when older fills are missing, and trusts a position bought after a sell-out', () => {
    const record = tradeRecord({
      fills: [
        // Bought before the record starts: this sale's cost is unknown.
        fill('2026-12-01', 'sell', 'QQQ', 5n, 600n, 'limit'),
        fill('2026-12-02', 'buy', 'QQQ', 2n, 200n),
      ],
      complete: false,
      book: { positions: { QQQ: position(2n), XOM: position(3n) } },
      refs: null,
      prices: [close('QQQ', 110), close('XOM', null)],
      limit: 1,
    });
    expect(record.trades).toEqual([
      expect.objectContaining({ side: 'buy', asset: 'QQQ' }),
    ]);
    expect(record.moreTrades).toBe(1);
    expect(record.realizedUsd).toBeNull();
    expect(record.holdings).toEqual([
      expect.objectContaining({
        asset: 'QQQ',
        costUsd: 200.01,
        resultUsd: 19.99,
      }),
      // No recorded buys and no close: unknown, never $0.
      expect.objectContaining({
        asset: 'XOM',
        costUsd: null,
        valueUsd: null,
        resultUsd: null,
        resultPct: null,
      }),
    ]);
  });

  it('keeps a cost unknown while shares bought before the record are still held', () => {
    // 10 QQQ were bought before the kept fills; 5 of them are still held.
    const record = tradeRecord({
      fills: [
        fill('2026-12-01', 'sell', 'QQQ', 5n, 500n),
        fill('2026-12-02', 'buy', 'QQQ', 2n, 200n),
        fill('2026-12-03', 'sell', 'QQQ', 2n, 300n),
      ],
      complete: false,
      book: { positions: { QQQ: position(5n) } },
      refs: null,
      prices: [close('QQQ', 100)],
      limit: 20,
    });
    expect(record.trades.map((t) => t.resultUsd)).toEqual([
      null,
      undefined,
      null,
    ]);
    expect(record.holdings[0]).toMatchObject({
      costUsd: null,
      resultUsd: null,
    });
  });

  it('reports no lifetime realized total from a cut-off record, even with only buys kept', () => {
    const record = tradeRecord({
      fills: [fill('2026-12-01', 'buy', 'QQQ', 2n, 200n)],
      complete: false,
      book: { positions: { QQQ: position(2n) } },
      refs: null,
      prices: [close('QQQ', 100)],
      limit: 20,
    });
    expect(record.realizedUsd).toBeNull();
    // QQQ was flat before the kept buy, so that holding's cost is known.
    expect(record.holdings[0]).toMatchObject({ costUsd: 200.01 });
  });

  it('refuses a cost when the recorded fills do not add up to the book', () => {
    const record = tradeRecord({
      fills: [fill('2026-12-01', 'buy', 'QQQ', 10n, 1000n)],
      complete: true,
      book: { positions: { QQQ: position(12n) } },
      refs: null,
      prices: [close('QQQ', 100)],
      limit: 20,
    });
    expect(record.holdings[0]).toMatchObject({
      costUsd: null,
      valueUsd: 1200,
      resultUsd: null,
    });
  });
});

describe('tradeRecord without fees', () => {
  // Paper buys stopped paying a fixed fee; they record `feeUsdcRaw: '0'`.
  it('costs a fee-free buy exactly its amount', () => {
    const free = { feeUsdcRaw: '0' };
    const record = tradeRecord({
      fills: [
        fill('2026-12-01', 'buy', 'QQQ', 10n, 1000n, undefined, free),
        fill('2026-12-08', 'sell', 'QQQ', 5n, 600n),
      ],
      complete: true,
      book: { positions: { QQQ: position(5n) } },
      refs: null,
      prices: [close('QQQ', 120)],
      limit: 20,
    });
    expect(record.trades[0]).toMatchObject({ resultUsd: 100, resultPct: 20 });
    expect(record.trades[1]).toMatchObject({ pricePerShare: 100 });
    expect(record.holdings[0]).toMatchObject({ costUsd: 500, resultUsd: 100 });
  });
});

describe('paperBookSummary', () => {
  it('reports the result against starting money, and unknown before the first mark', () => {
    const base = {
      cashUsdcRaw: String(4_000n * USD),
      positions: {},
      peakUsd: 10_500,
      previousCloseUsd: null,
      markDay: null,
      lastMarkAt: null,
      startingUsd: 10_000,
    };
    expect(paperBookSummary({ ...base, lastMarkUsd: 10_250 })).toMatchObject({
      valueUsd: 10_250,
      cashUsd: 4000,
      resultUsd: 250,
      resultPct: 2.5,
    });
    expect(paperBookSummary({ ...base, lastMarkUsd: null })).toMatchObject({
      valueUsd: null,
      resultUsd: null,
      resultPct: null,
    });
  });
});

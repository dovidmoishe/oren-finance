import { Logger } from '@nestjs/common';
import type { TokensService } from '../tokens/tokens.service';
import {
  MAX_PRICE_GAP_MS,
  mergePoints,
  nearestPrice,
  SNAPSHOT_BATCH,
  WrappedPrices,
  type PricePoints,
} from './wrapped.prices';
import { WSOL_MINT } from './wrapped.trades';

const HOUR = 3_600_000;

beforeAll(() => {
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('nearestPrice', () => {
  const points: PricePoints = [
    [0, 100],
    [10 * HOUR, 110],
    [20 * HOUR, 120],
  ];

  it('takes the closest point either side', () => {
    expect(nearestPrice(points, 4 * HOUR)).toBe(100);
    expect(nearestPrice(points, 6 * HOUR)).toBe(110);
    expect(nearestPrice(points, 20 * HOUR)).toBe(120);
    expect(nearestPrice(points, -HOUR)).toBe(100);
  });

  it('gives up when the nearest point is more than two days away', () => {
    expect(nearestPrice(points, 20 * HOUR + MAX_PRICE_GAP_MS + 1)).toBeNull();
    expect(nearestPrice([], 0)).toBeNull();
  });
});

describe('mergePoints', () => {
  it('sorts, de-duplicates and drops implausible SOL prices', () => {
    expect(
      mergePoints(
        [
          [20, 120],
          [0, 100],
        ],
        [
          [20, 121],
          [10, 0],
          [30, Number.NaN],
        ],
      ),
    ).toEqual([
      [0, 100],
      [20, 121],
    ]);
  });
});

function bar(at: number, close: number) {
  return {
    assetId: 'solana',
    timestamp: new Date(at),
    open: close,
    high: close,
    low: close,
    close,
    volume: 1,
  };
}

function setup() {
  const tokens = {
    getStock: jest.fn(),
    getOHLCV: jest.fn(),
    getMarketSnapshots: jest.fn(),
  };
  const prices = new WrappedPrices(tokens as unknown as TokensService);
  return { prices, tokens };
}

describe('WrappedPrices.solHistory', () => {
  it('reads SOL daily candles from tokens.xyz, plus hourly ones for the last 30 days', async () => {
    const { prices, tokens } = setup();
    const to = 200 * 24 * HOUR;
    tokens.getOHLCV
      .mockResolvedValueOnce([bar(0, 100)])
      .mockResolvedValueOnce([bar(to - HOUR, 200)]);
    const at = await prices.solHistory(0, to);
    expect(tokens.getOHLCV).toHaveBeenNthCalledWith(
      1,
      'solana',
      expect.objectContaining({ timeframe: '1D', mint: WSOL_MINT }),
    );
    expect(tokens.getOHLCV).toHaveBeenNthCalledWith(
      2,
      'solana',
      expect.objectContaining({
        timeframe: '1H',
        start: new Date(to - 30 * 24 * HOUR),
      }),
    );
    expect(at?.(to)).toBe(200);
    expect(at?.(0)).toBe(100);
  });

  it('asks once for a short range', async () => {
    const { prices, tokens } = setup();
    tokens.getOHLCV.mockResolvedValueOnce([bar(0, 150)]);
    const at = await prices.solHistory(0, 10 * HOUR);
    expect(tokens.getOHLCV).toHaveBeenCalledTimes(1);
    expect(at?.(HOUR)).toBe(150);
  });

  it('keeps the daily candles when the hourly ones fail', async () => {
    const { prices, tokens } = setup();
    const to = 200 * 24 * HOUR;
    tokens.getOHLCV.mockImplementation(
      (_id: string, { timeframe }: { timeframe: string }) =>
        timeframe === '1D'
          ? Promise.resolve([bar(0, 100)])
          : Promise.reject(new Error('hourly down')),
    );
    const at = await prices.solHistory(0, to);
    expect(at?.(HOUR)).toBe(100);
  });

  it('fails soft, leaving SOL-paid trades unpriced', async () => {
    const { prices, tokens } = setup();
    tokens.getOHLCV.mockRejectedValue(new Error('down'));
    expect(await prices.solHistory(0, 1_000)).toBeUndefined();
  });
});

describe('WrappedPrices.current', () => {
  it('prices crypto by mint from tokens.xyz market snapshots, 250 at a time', async () => {
    const { prices, tokens } = setup();
    const ids = Array.from(
      { length: SNAPSHOT_BATCH + 2 },
      (_, i) => `mint${i}`,
    );
    tokens.getMarketSnapshots
      .mockResolvedValueOnce([
        { mint: 'mint0', price: 1.5 },
        { mint: 'mint1', price: Number.NaN },
      ])
      .mockRejectedValueOnce(new Error('rate limited'));
    const result = await prices.current('crypto', ids);
    expect(tokens.getMarketSnapshots).toHaveBeenCalledTimes(2);
    expect(
      (tokens.getMarketSnapshots.mock.calls[0] as unknown[][])[0],
    ).toHaveLength(SNAPSHOT_BATCH);
    expect([...result]).toEqual([['mint0', 1.5]]);
  });

  it('prices stocks by asset id and skips the ones that fail', async () => {
    const { prices, tokens } = setup();
    tokens.getStock.mockImplementation((id: string) =>
      id === 'tsla'
        ? Promise.reject(new Error('gone'))
        : Promise.resolve({ price: 250 }),
    );
    const result = await prices.current('stocks', ['aapl', 'tsla']);
    expect([...result]).toEqual([['aapl', 250]]);
  });
});

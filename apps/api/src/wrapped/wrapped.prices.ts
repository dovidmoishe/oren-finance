import { Injectable, Logger } from '@nestjs/common';
import type { WrappedKind } from '../../types/wrapped';
import { TokensService } from '../tokens/tokens.service';
import type { SolPriceAt } from './wrapped.pnl';
import { WSOL_MINT } from './wrapped.trades';

/** Hourly SOL candles for this recent stretch, daily before it. */
const HOURLY_RANGE_MS = 30 * 86_400_000;
/** A point further than this from a trade is too far to price it. */
export const MAX_PRICE_GAP_MS = 2 * 86_400_000;
/** tokens.xyz market snapshots take up to 250 mints per request. */
export const SNAPSHOT_BATCH = 250;
const SOL_USD_MIN = 1;
const SOL_USD_MAX = 100_000;

/** [time ms, USD] points, oldest first. */
export type PricePoints = Array<[number, number]>;

/** The price at the point nearest `at`, or null when the nearest is over two days away. */
export function nearestPrice(points: PricePoints, at: number): number | null {
  if (!points.length) return null;
  let low = 0;
  let high = points.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (points[mid][0] < at) low = mid + 1;
    else high = mid;
  }
  const candidates = [points[low], points[low - 1]].filter(Boolean);
  const best = candidates.reduce((a, b) =>
    Math.abs(a[0] - at) <= Math.abs(b[0] - at) ? a : b,
  );
  return Math.abs(best[0] - at) <= MAX_PRICE_GAP_MS ? best[1] : null;
}

/** Merges price series, de-duplicated and sorted; finer points win where both exist. */
export function mergePoints(...series: PricePoints[]): PricePoints {
  const byTime = new Map<number, number>();
  for (const points of series)
    for (const [at, price] of points)
      if (
        Number.isFinite(at) &&
        Number.isFinite(price) &&
        price >= SOL_USD_MIN &&
        price <= SOL_USD_MAX
      )
        byTime.set(at, price);
  return [...byTime].sort((a, b) => a[0] - b[0]);
}

/**
 * Prices for Wrapped PnL, all from tokens.xyz (Oren's market data): SOL's USD history to
 * value trades paid in SOL, and today's prices for what's still held. Every lookup fails
 * soft: a missing price leaves those trades unpriced rather than failing the build.
 */
@Injectable()
export class WrappedPrices {
  private readonly logger = new Logger(WrappedPrices.name);

  constructor(private readonly tokens: TokensService) {}

  /** SOL's USD price over [from, to]: daily candles, and hourly for the last 30 days. */
  async solHistory(from: number, to: number): Promise<SolPriceAt | undefined> {
    // Each series fails on its own, so one bad call doesn't throw away the other.
    const read = async (start: number, interval: '1D' | '1H') => {
      try {
        return await this.solCandles(start, to, interval);
      } catch (error) {
        this.logger.warn(
          `SOL ${interval} price history unavailable: ${describe(error)}`,
        );
        return [];
      }
    };
    const series = await Promise.all([
      read(from, '1D'),
      ...(to - from > HOURLY_RANGE_MS
        ? [read(to - HOURLY_RANGE_MS, '1H')]
        : []),
    ]);
    const points = mergePoints(...series);
    if (!points.length) return undefined;
    return (at) => nearestPrice(points, at);
  }

  /** Today's USD price per unit, by asset id. Stocks by Oren asset id, crypto by mint. */
  async current(
    kind: WrappedKind,
    assetIds: string[],
  ): Promise<Map<string, number>> {
    const prices = new Map<string, number>();
    if (!assetIds.length) return prices;
    if (kind === 'stocks') {
      await Promise.all(
        assetIds.map(async (assetId) => {
          try {
            const price = (await this.tokens.getStock(assetId)).price;
            if (
              typeof price === 'number' &&
              Number.isFinite(price) &&
              price > 0
            )
              prices.set(assetId, price);
          } catch (error) {
            this.logger.warn(
              `No current price for ${assetId}: ${describe(error)}`,
            );
          }
        }),
      );
      return prices;
    }
    for (let start = 0; start < assetIds.length; start += SNAPSHOT_BATCH) {
      const batch = assetIds.slice(start, start + SNAPSHOT_BATCH);
      try {
        for (const snapshot of await this.tokens.getMarketSnapshots(batch)) {
          const price = Number(snapshot.price);
          if (snapshot.mint && Number.isFinite(price) && price > 0)
            prices.set(snapshot.mint, price);
        }
      } catch (error) {
        this.logger.warn(
          `No current prices for ${batch.length} tokens: ${describe(error)}`,
        );
      }
    }
    return prices;
  }

  /** SOL candles as [mid-candle time, close] points. */
  private async solCandles(
    from: number,
    to: number,
    interval: '1D' | '1H',
  ): Promise<PricePoints> {
    const half = interval === '1D' ? 43_200_000 : 1_800_000;
    const bars = await this.tokens.getOHLCV('solana', {
      start: new Date(from),
      end: new Date(to),
      timeframe: interval,
      mint: WSOL_MINT,
    });
    return bars.map((bar): [number, number] => [
      bar.timestamp.getTime() + half,
      bar.close,
    ]);
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

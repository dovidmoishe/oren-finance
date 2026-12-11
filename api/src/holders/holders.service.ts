import { Injectable, Logger } from '@nestjs/common';
import { CoinGeckoClient } from '../coingecko/coingecko.client';
import { coinForStock } from '../coingecko/stock-coins';
import { MarketReadCache } from '../market/market-read-cache';
import { TokensService } from '../tokens/tokens.service';
import { holderRead, utcDay, type HolderRead } from './holder-read';
import { HoldersRepository } from './holders.repository';

const MINUTE = 60_000;
const DAY = 86_400_000;
/** Token Info is fetched again for a mint at most this often. */
export const INFO_REFRESH_MS = 60 * MINUTE;
/** Stored days the read looks back over (30 days plus slack). */
const HISTORY_DAYS = 40;

export type HolderActivity =
  | ({
      available: true;
      assetId: string;
      ticker: string;
      /** The verified Solana token the numbers describe, never resolved by symbol. */
      mint: string;
      symbol?: string;
      source: 'CoinGecko onchain data (beta)';
    } & HolderRead)
  | {
      available: false;
      assetId: string;
      ticker: string;
      reason: string;
    };

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown error';
}

/**
 * Holder counts for a stock's Solana token. Counts are stored once a day per
 * mint; reads come from storage, refreshed at most hourly, so a user never
 * triggers an uncached paid call per request.
 */
@Injectable()
export class HoldersService {
  private readonly logger = new Logger(HoldersService.name);
  private readonly reads = new MarketReadCache<HolderActivity>(10 * MINUTE);
  /** Mints whose chart backfill was tried in this process, so a plan without it is asked once. */
  private readonly backfillTried = new Set<string>();

  constructor(
    private readonly tokens: TokensService,
    private readonly coingecko: CoinGeckoClient,
    private readonly repository: HoldersRepository,
  ) {}

  get configured(): boolean {
    return this.coingecko.configured;
  }

  activity(stock: { id: string; ticker: string }): Promise<HolderActivity> {
    return this.reads.get(stock.id, () => this.load(stock));
  }

  /**
   * Fetches and stores today's Token Info for a mint when it is due: after an
   * hour for a read, or once per UTC day for the snapshot job (`daily`).
   */
  async refresh(mint: string, now = Date.now(), daily = false): Promise<void> {
    const last = await this.repository.lastInfoFetch(mint);
    if (last && now - last.getTime() < INFO_REFRESH_MS) return;
    if (daily && last && utcDay(last) === utcDay(now)) return;
    const info = await this.coingecko.tokenHolders(mint);
    if (info) await this.repository.saveInfo(mint, utcDay(now), info);
  }

  private async load(stock: {
    id: string;
    ticker: string;
  }): Promise<HolderActivity> {
    const unavailable = (reason: string): HolderActivity => ({
      available: false,
      assetId: stock.id,
      ticker: stock.ticker,
      reason,
    });
    if (!this.coingecko.configured)
      return unavailable('Holder data is not set up.');
    const variants = await this.tokens.getVariants(stock.id);
    const coin = await coinForStock(this.coingecko, variants);
    if (!coin)
      return unavailable('CoinGecko lists no Solana token for this stock.');
    const { mint } = coin;

    try {
      await this.refresh(mint);
    } catch (error) {
      // Stored days still answer; the read says how old they are.
      this.logger.warn(`Holder refresh failed: mint=${mint} ${message(error)}`);
    }
    await this.backfill(mint);

    const now = Date.now();
    const days = await this.repository.history(
      mint,
      utcDay(now - HISTORY_DAYS * DAY),
    );
    const read = holderRead(days, now);
    if (!read)
      return unavailable('CoinGecko has no holder data for this token yet.');
    return {
      available: true,
      assetId: stock.id,
      ticker: stock.ticker,
      mint,
      symbol: variants.find((v) => v.mint === mint)?.symbol,
      source: 'CoinGecko onchain data (beta)',
      ...read,
    };
  }

  /** Daily counts for the last 30 days, once per mint; skipped when the plan lacks the chart. */
  private async backfill(mint: string): Promise<void> {
    if (this.backfillTried.has(mint)) return;
    this.backfillTried.add(mint);
    try {
      if (await this.repository.hasChart(mint)) return;
      const points = await this.coingecko.holdersChart(mint, '30');
      const byDay = new Map<string, number>();
      for (const [at, count] of points) byDay.set(utcDay(at), count);
      await this.repository.saveChart(
        mint,
        [...byDay].map(([day, count]) => ({ day, count })),
      );
    } catch (error) {
      this.logger.warn(
        `Holder chart backfill skipped: mint=${mint} ${message(error)}`,
      );
    }
  }
}

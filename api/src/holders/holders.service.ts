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
      investors?: Awaited<ReturnType<HoldersRepository['signals']>>;
      source: 'CoinGecko onchain data (beta)';
    } & HolderRead)
  | {
      available: false;
      assetId: string;
      ticker: string;
      reason: string;
    };

/**
 * Holder counts for a stock's Solana token. Counts are stored once a day per
 * mint; reads come from storage, refreshed at most hourly, so a user never
 * triggers an uncached paid call per request.
 */
@Injectable()
export class HoldersService {
  private readonly logger = new Logger(HoldersService.name);
  private readonly reads = new MarketReadCache<HolderActivity>(10 * MINUTE);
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
    await this.run(mint, 'info', async () => {
      const info = await this.coingecko.tokenHolders(mint);
      if (
        !info ||
        (info.updatedAt && info.updatedAt.getTime() > Date.now() + MINUTE)
      )
        return null;
      await this.repository.saveInfo(mint, utcDay(now), info);
      return 1;
    });
  }

  private async run(
    mint: string,
    job: 'info' | '30' | 'max' | 'ranked',
    fetch: () => Promise<number | null>,
  ) {
    if (!(await this.repository.claim(mint, job))) return;
    let hours: number | null = null;
    try {
      hours = await fetch();
    } catch (error) {
      this.logger.warn({
        mint,
        job,
        error: error instanceof Error ? error.name : 'unknown',
      });
      if (error instanceof Error && /returned (401|403)/.test(error.message)) {
        await this.repository.finish(mint, job, 24, true);
        return;
      }
    }
    await this.repository.finish(
      mint,
      job,
      hours ?? (job === 'info' ? 1 : 6),
      hours === null,
    );
  }

  private async resolve(assetId: string) {
    const variants = await this.tokens.getVariants(assetId);
    const coin = await coinForStock(this.coingecko, variants);
    if (!coin) return null;
    const symbol =
      variants.find((v) => v.mint === coin.mint)?.symbol || coin.mint;
    await this.repository.remember(assetId, coin.mint, symbol);
    return { mint: coin.mint, symbol };
  }

  async collect(assetId: string, now: number) {
    const coin = await this.resolve(assetId);
    if (!coin) return false;
    const { mint } = coin;
    await this.refresh(mint, now, true);
    await this.backfill(mint);
    await this.run(mint, 'ranked', async () => {
      const ranks = await this.coingecko.topHolders(mint);
      if (!ranks || utcDay(ranks.last_updated_at) !== utcDay(now)) return null;
      await this.repository.saveRanks(mint, utcDay(now), ranks);
      return 24;
    });
    const read = await this.read(mint, now);
    if (!read || read.asOfDay !== utcDay(now)) return false;
    await this.repository.signals(mint, read);
    return read.dataQuality !== 'stale';
  }

  private async read(mint: string, now: number) {
    const days = await this.repository.history(
      mint,
      utcDay(now - HISTORY_DAYS * DAY),
    );
    const read = holderRead(days, now);
    if (read && (await this.repository.degraded(mint)))
      read.dataQuality = 'stale';
    return read;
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
    if (!this.configured) return unavailable('Holder data is not set up.');
    let fallback = false;
    const coin = await this.resolve(stock.id).catch(async (error: unknown) => {
      fallback = true;
      this.logger.warn({
        assetId: stock.id,
        error: error instanceof Error ? error.name : 'unknown',
      });
      return this.repository.known(stock.id);
    });
    if (!coin) return unavailable('No verified token is available.');
    const { mint, symbol } = coin;
    if (!fallback) {
      await this.refresh(mint);
      await this.backfill(mint);
    }
    const read = await this.read(mint, Date.now());
    if (!read)
      return unavailable('CoinGecko has no holder data for this token yet.');
    if (fallback) read.dataQuality = 'stale';
    const investors =
      read.dataQuality === 'stale'
        ? null
        : await this.repository.observed(mint, read.asOfDay);
    return {
      available: true,
      assetId: stock.id,
      ticker: stock.ticker,
      mint,
      symbol,
      source: 'CoinGecko onchain data (beta)',
      ...read,
      investors,
    };
  }

  async card(assetId: string) {
    const coin = await this.repository.known(assetId);
    if (!coin) return { available: false };
    const history = await this.repository.history(coin.mint, '2001-01-01');
    const read = holderRead(history);
    if (!read) return { available: false };
    if (await this.repository.degraded(coin.mint)) read.dataQuality = 'stale';
    const ranks = await this.repository.ranks(coin.mint, read.asOfDay);
    const investors =
      read.dataQuality === 'stale'
        ? null
        : await this.repository.observed(coin.mint, read.asOfDay);
    return {
      available: true,
      symbol: coin.symbol,
      ...read,
      history: history.map((row) => ({ day: row.day, count: row.holderCount })),
      flow: investors?.whaleNetFlowPct ?? null,
      holders: ranks.map((row) => ({
        kind: row.class,
        short: row.address.slice(0, 4) + '…' + row.address.slice(-4),
        explorer: 'https://solscan.io/account/' + row.address,
      })),
    };
  }

  private async backfill(mint: string) {
    for (const range of ['30', 'max'] as const) {
      await this.run(mint, range, async () => {
        const points = await this.coingecko.holdersChart(mint, range);
        const days = new Map<string, number>();
        for (const [at, count] of points)
          if (at <= Date.now()) days.set(utcDay(at), count);
        if (!days.size) return null;
        await this.repository.saveChart(
          mint,
          Array.from(days, ([day, count]) => ({ day, count })),
        );
        // A short daily series may gain a missing baseline on the next refresh.
        return days.size < (range === '30' ? 30 : 4) ? 24 : 24 * 180;
      });
    }
  }
}

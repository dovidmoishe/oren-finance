import { Injectable, Logger } from '@nestjs/common';
import { CoinGeckoClient } from '../coingecko/coingecko.client';
import { coinForStock } from '../coingecko/stock-coins';
import { MarketReadCache } from '../market/market-read-cache';
import { TokensService } from '../tokens/tokens.service';
import {
  holderRead,
  utcDay,
  type HolderRead,
  type HolderDay,
} from './holder-read';
import { HoldersRepository } from './holders.repository';

const MINUTE = 60_000;

/** Token Info is fetched again for a mint at most this often. */
export const INFO_REFRESH_MS = 60 * MINUTE;
/** Whether the caller may see reviewed wallet classes and investor signals. */
export interface HolderAccess {
  investors: boolean;
}

export type HolderActivity =
  | ({
      available: true;
      assetId: string;
      ticker: string;
      /** The verified Solana token the numbers describe, never resolved by symbol. */
      mint: string;
      symbol?: string;
      investors?: Awaited<ReturnType<HoldersRepository['observed']>>;
      source: 'CoinGecko onchain data (beta)';
    } & HolderRead)
  | {
      available: false;
      assetId: string;
      ticker: string;
      reason: string;
    };

type DisplayRead = {
  mint: string;
  symbol: string;
  read: HolderRead;
  history: HolderDay[];
  investors: Awaited<ReturnType<HoldersRepository['observed']>>;
};
@Injectable()
export class HoldersService {
  private readonly logger = new Logger(HoldersService.name);
  private readonly reads = new MarketReadCache<DisplayRead | null>(10 * MINUTE);
  constructor(
    private readonly tokens: TokensService,
    private readonly coingecko: CoinGeckoClient,
    private readonly repository: HoldersRepository,
  ) {}

  get configured(): boolean {
    return this.coingecko.configured;
  }

  /**
   * Public aggregates (count, growth, supply split) for any signed-in caller.
   * `investors` adds the reviewed investor read, which is privileged.
   */
  async activity(
    stock: { id: string; ticker: string },
    access: HolderAccess = { investors: false },
  ): Promise<HolderActivity> {
    const data = await this.display(stock.id);
    if (!data)
      return {
        available: false,
        assetId: stock.id,
        ticker: stock.ticker,
        reason: 'CoinGecko has no holder data for this token yet.',
      };
    return {
      available: true,
      assetId: stock.id,
      ticker: stock.ticker,
      mint: data.mint,
      symbol: data.symbol,
      source: 'CoinGecko onchain data (beta)',
      ...data.read,
      ...(access.investors ? { investors: data.investors } : {}),
    };
  }

  async refresh(mint: string, now = Date.now()) {
    const last = await this.repository.lastInfoFetch(mint);
    if (last && now - last.getTime() < INFO_REFRESH_MS) return;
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
    await this.snapshot(mint, now);
    return (await this.repository.ranks(mint, utcDay(now))).length > 0;
  }

  private async snapshot(mint: string, now: number) {
    await this.run(mint, 'ranked', async () => {
      const ranks = await this.coingecko.topHolders(mint);
      if (!ranks || utcDay(ranks.last_updated_at) !== utcDay(now)) return null;
      await this.repository.saveRanks(mint, utcDay(now), ranks);
      await this.repository.signals(mint, utcDay(now));
      return 24;
    });
  }

  private display(assetId: string) {
    return this.reads.get(assetId, () => this.load(assetId));
  }

  private async load(assetId: string): Promise<DisplayRead | null> {
    if (!this.configured) return null;
    let fallback = false;
    const coin = await this.resolve(assetId).catch(async (error: unknown) => {
      fallback = true;
      this.logger.warn({
        assetId,
        error: error instanceof Error ? error.name : 'unknown',
      });
      return this.repository.known(assetId);
    });
    if (!coin) return null;
    const { mint, symbol } = coin;
    if (!fallback) {
      await Promise.all([this.refresh(mint), this.refreshCharts(mint)]);
      await this.snapshot(mint, Date.now());
    }
    const history = await this.repository.history(mint, '2001-01-01');
    const read = holderRead(history);
    if (!read) return null;
    if (fallback || (await this.repository.degraded(mint)))
      read.dataQuality = 'stale';
    const investors =
      read.dataQuality === 'stale'
        ? null
        : await this.repository.observed(mint, read.asOfDay);
    return { mint, symbol, history, read, investors };
  }

  /**
   * The stock card. Without `investors` the wallet ranking and investor flow
   * are left empty: classifications are reviewed, privileged data.
   */
  async card(assetId: string, access: HolderAccess = { investors: false }) {
    const data = await this.display(assetId);
    if (!data) return { available: false };
    const { mint, symbol, history, read, investors } = data;
    const ranks = access.investors
      ? await this.repository.ranks(mint, read.asOfDay)
      : [];
    return {
      available: true,
      symbol,
      ...read,
      history: history.map((row) => ({ day: row.day, count: row.holderCount })),
      flow: access.investors ? (investors?.whaleNetFlowPct ?? null) : null,
      holders: ranks.map((row) => ({
        kind: row.class,
        short: row.address.slice(0, 4) + '…' + row.address.slice(-4),
        explorer: 'https://solscan.io/account/' + row.address,
      })),
    };
  }

  private async refreshCharts(mint: string) {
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
          range,
        );
        return range === '30' ? 1 : 24;
      });
    }
  }
}

import { HttpException, Injectable, Logger } from '@nestjs/common';
import type { StockCoinGeckoQuote } from '../../types';
import { USDC_MINT } from '../config/constants';
import { CoinGeckoClient } from '../coingecko/coingecko.client';
import { summarizeDexActivity, type DexActivity } from '../coingecko/dex-pools';
import { coinForStock } from '../coingecko/stock-coins';
import { TokensService } from '../tokens/tokens.service';
import { MarketReadCache } from './market-read-cache';
import {
  StockCoinGeckoService,
  StockNotOnCoinGeckoError,
} from './stock-coingecko.service';

/** GeckoTerminal refreshes pool stats about once a minute. */
const POOLS_TTL_MS = 60_000;

export const MARKET_SOURCE = 'CoinGecko /simple/price';
export const DEX_SOURCE = 'CoinGecko onchain DEX pools (GeckoTerminal)';

/** A section the research could not fill, with a reason safe to show. */
export interface Unavailable {
  status: 'unavailable';
  reason: string;
}

export type MarketSection =
  | ({ status: 'ok'; source: typeof MARKET_SOURCE } & StockCoinGeckoQuote)
  | Unavailable;

export type DexSection =
  | ({
      status: 'ok';
      source: typeof DEX_SOURCE;
      mint: string;
      symbol?: string;
      /** When Oren read the pools from CoinGecko (ISO); pools carry no timestamp. */
      fetchedAt: string;
    } & DexActivity)
  | Unavailable;

/**
 * Public market research for a stock's Solana token: CoinGecko's price,
 * volume, market cap and gap to the stock, plus DEX liquidity and recent
 * swaps. Each section fails on its own, so one outage never hides the other.
 */
export interface TokenResearch {
  assetId: string;
  market: MarketSection;
  dex: DexSection;
}

@Injectable()
export class TokenResearchService {
  private readonly log = new Logger(TokenResearchService.name);
  /** Per mint; a token without pools is cached too, provider errors are not. */
  private readonly pools = new MarketReadCache<DexSection>(POOLS_TTL_MS);

  constructor(
    private readonly tokens: TokensService,
    private readonly coingecko: CoinGeckoClient,
    private readonly quotes: StockCoinGeckoService,
  ) {}

  get configured(): boolean {
    return this.coingecko.configured;
  }

  async research(assetId: string): Promise<TokenResearch> {
    if (!this.configured) {
      const off: Unavailable = {
        status: 'unavailable',
        reason: 'CoinGecko is not set up',
      };
      return { assetId, market: off, dex: off };
    }
    const [market, dex] = await Promise.all([
      this.market(assetId),
      this.dex(assetId),
    ]);
    return { assetId, market, dex };
  }

  private async market(assetId: string): Promise<MarketSection> {
    try {
      const quote = await this.quotes.quote(assetId);
      return { status: 'ok', source: MARKET_SOURCE, ...quote };
    } catch (error) {
      if (error instanceof StockNotOnCoinGeckoError)
        return { status: 'unavailable', reason: error.message };
      this.warn('market', assetId, error);
      return {
        status: 'unavailable',
        reason:
          error instanceof HttpException
            ? error.message
            : 'CoinGecko is unavailable',
      };
    }
  }

  private async dex(assetId: string): Promise<DexSection> {
    try {
      const token = await this.token(assetId);
      if (!token)
        return {
          status: 'unavailable',
          reason: 'This stock has no tradable Solana token',
        };
      return await this.pools.get(token.mint, async () => {
        const pools = await this.coingecko.tokenPools(token.mint);
        if (!pools?.length)
          return {
            status: 'unavailable',
            reason: 'CoinGecko lists no DEX pools for this token',
          };
        return {
          status: 'ok',
          source: DEX_SOURCE,
          mint: token.mint,
          symbol: token.symbol,
          fetchedAt: new Date().toISOString(),
          ...summarizeDexActivity(pools),
        };
      });
    } catch (error) {
      this.warn('dex', assetId, error);
      return {
        status: 'unavailable',
        reason: 'CoinGecko DEX data is unavailable',
      };
    }
  }

  /**
   * The token whose pools describe the stock: the one CoinGecko lists,
   * preferring xStocks, else the most liquid tradable variant. Pools are
   * looked up by mint, never by symbol.
   */
  private async token(assetId: string) {
    const variants = await this.tokens.getVariants(assetId);
    const coin = await coinForStock(this.coingecko, variants);
    const mint =
      coin?.mint ??
      variants
        .filter((v) => v.tradable && v.mint && v.mint !== USDC_MINT)
        .sort((a, b) => (b.liquidity ?? 0) - (a.liquidity ?? 0))[0]?.mint;
    if (!mint) return null;
    return { mint, symbol: variants.find((v) => v.mint === mint)?.symbol };
  }

  private warn(section: 'market' | 'dex', assetId: string, error: unknown) {
    this.log.warn({
      assetId,
      section,
      error: error instanceof Error ? error.name : 'unknown',
    });
  }
}

import { Injectable } from '@nestjs/common';
import type { AssetRef, PriceMode } from '../../types/strategies';
import {
  COINGECKO_ETF_COINS,
  CoinGeckoClient,
} from '../coingecko/coingecko.client';
import { coinForStock } from '../coingecko/stock-coins';
import { TokensService } from '../tokens/tokens.service';
import { TokensStrategyMarket } from './market';

/** An asset has no price source in the chosen mode; the message is safe to show. */
export class PriceSourceError extends Error {
  override name = 'PriceSourceError';
}

/**
 * Picks where an agent's or a test's daily closes come from, so creation,
 * history replay and the scheduled paper runs read the same coin. ETFs use
 * the reviewed coin list; a stock's coin is found from its tokens' Solana
 * mints, the traded token first, never from a name search.
 */
@Injectable()
export class StrategyPriceSources {
  constructor(
    private readonly market: TokensStrategyMarket,
    private readonly tokens: TokensService,
    private readonly coingecko: CoinGeckoClient,
  ) {}

  /**
   * Tradable refs for a new paper agent. `stock` resolves exactly as agents
   * always have. `coingecko_token` pins each asset to its CoinGecko coin and
   * refuses, naming them, assets CoinGecko lists none for. Untradable
   * tickers are left out, for the run store to refuse.
   */
  async forRun(
    tickers: string[],
    mode: PriceMode,
    now: Date,
  ): Promise<Record<string, AssetRef>> {
    const refs = await this.market.resolve(tickers, mode);
    if (mode === 'stock') return refs;
    const pinned: Record<string, AssetRef> = {};
    const unpriced: string[] = [];
    for (const [ticker, ref] of Object.entries(refs)) {
      const coin = await this.tokenCoin(ticker, ref.assetId, ref.mint);
      if (!coin) {
        unpriced.push(ticker);
        continue;
      }
      pinned[ticker] = {
        ...ref,
        coingeckoId: coin.id,
        price: {
          mode: 'coingecko_token',
          coingeckoId: coin.id,
          mint: coin.mint,
          pinnedAt: now.toISOString(),
        },
      };
    }
    if (unpriced.length)
      throw new PriceSourceError(
        `CoinGecko lists no token price for ${unpriced.join(', ')}`,
      );
    return pinned;
  }

  /**
   * The CoinGecko coin for a ticker's tokenized stock: the reviewed coin for
   * an ETF, else looked up from every tokenized variant's mint, `traded`
   * first. Null when CoinGecko lists none.
   */
  async tokenCoin(
    ticker: string,
    assetId: string,
    traded?: string,
  ): Promise<{ id: string; mint: string | null } | null> {
    const etf = COINGECKO_ETF_COINS[ticker];
    if (etf) return { id: etf, mint: null };
    return coinForStock(
      this.coingecko,
      await this.tokens.getVariants(assetId),
      traded,
    );
  }
}

import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { StockCoinGeckoQuote } from '../../types';
import {
  COINGECKO_ETF_COINS,
  CoinGeckoClient,
  CoinGeckoUnavailableError,
} from '../coingecko/coingecko.client';
import { coinForStock } from '../coingecko/stock-coins';
import { TokensService } from '../tokens/tokens.service';
import { MarketReadCache } from './market-read-cache';

/** CoinGecko refreshes `/simple/price` about once a minute. */
const QUOTE_TTL_MS = 60_000;

/** The stock's token is not listed on CoinGecko; safe to show. */
export class StockNotOnCoinGeckoError extends NotFoundException {
  constructor() {
    super('CoinGecko lists no token for this stock');
  }
}

/**
 * A stock's token as CoinGecko prices it, beside Oren's reference price for
 * the stock. ETFs use the reviewed xStock list; stocks are matched by mint.
 */
@Injectable()
export class StockCoinGeckoService {
  private readonly log = new Logger(StockCoinGeckoService.name);
  private readonly cache = new MarketReadCache<StockCoinGeckoQuote>(
    QUOTE_TTL_MS,
  );

  constructor(
    private readonly tokens: TokensService,
    private readonly coingecko: CoinGeckoClient,
  ) {}

  quote(assetId: string): Promise<StockCoinGeckoQuote> {
    if (!this.coingecko.configured)
      throw new ServiceUnavailableException('CoinGecko is not set up');
    return this.cache.get(assetId, () => this.load(assetId));
  }

  private async load(assetId: string): Promise<StockCoinGeckoQuote> {
    try {
      const [stock, variants] = await Promise.all([
        this.tokens.getStock(assetId),
        this.tokens.getVariants(assetId),
      ]);
      // Tokens sometimes gives an ETF its xStock symbol (SPYX for SPY).
      const ticker = stock.ticker.toUpperCase();
      const etf =
        COINGECKO_ETF_COINS[ticker] ??
        COINGECKO_ETF_COINS[ticker.replace(/X$/, '')];
      const coin: { id: string; mint?: string } | null = etf
        ? { id: etf }
        : await coinForStock(this.coingecko, variants);
      if (!coin) throw new StockNotOnCoinGeckoError();
      const token = coin.mint
        ? variants.find((v) => v.mint === coin.mint)
        : undefined;
      const market = (await this.coingecko.marketQuotes([coin.id]))[coin.id];
      if (!market) throw new StockNotOnCoinGeckoError();
      const stockPrice =
        typeof stock.price === 'number' && stock.price > 0
          ? stock.price
          : undefined;
      return {
        assetId: stock.id,
        coinId: coin.id,
        mint: coin.mint,
        symbol: token?.symbol,
        // Some feeds repeat the symbol as the issuer; that is no issuer at all.
        issuer: token?.issuer !== token?.symbol ? token?.issuer : undefined,
        priceUsd: market.priceUsd,
        change24hPct: market.change24hPct,
        volume24hUsd: market.volume24hUsd,
        marketCapUsd: market.marketCapUsd,
        updatedAt: market.updatedAt?.toISOString(),
        stockPriceUsd: stockPrice,
        gapPct:
          stockPrice === undefined
            ? undefined
            : (market.priceUsd / stockPrice - 1) * 100,
        url: `https://www.coingecko.com/en/coins/${encodeURIComponent(coin.id)}`,
      };
    } catch (error) {
      if (error instanceof CoinGeckoUnavailableError) {
        this.log.warn(
          `CoinGecko quote failed: assetId=${assetId} error=${error.message}`,
        );
        throw new ServiceUnavailableException('CoinGecko is unavailable');
      }
      throw error;
    }
  }
}

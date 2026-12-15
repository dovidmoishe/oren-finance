import type { StockOpportunity } from './analysis';
import type { EquityCategory } from './equity';

export type ChartRange = '1D' | '1W' | '1M' | '3M' | '1Y' | 'ALL';
export type ChartInterval = '1m' | '5m' | '15m' | '1H' | '4H' | '1D';

/** Normalized OHLCV candle from Tokens API via Nest. */
export interface MarketCandle {
  timestamp: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface OhlcvBar extends MarketCandle {
  assetId: string;
  ticker?: string;
  vwap?: number;
}

export interface ChartSeries {
  assetId: string;
  ticker: string;
  range: ChartRange;
  interval?: ChartInterval;
  candles: MarketCandle[];
}

export interface MarketMover {
  assetId: string;
  ticker: string;
  name: string;
  logo?: string;
  category?: EquityCategory;
  price: number;
  priceChange24h: number;
  volume24h?: number;
}

export interface MarketsOverview {
  trending: MarketMover[];
  topMovers: MarketMover[];
  opportunities: StockOpportunity[];
}

/**
 * GET /stocks/:assetId/coingecko: the stock's token as CoinGecko prices it,
 * next to Oren's reference price for the stock.
 */
export interface StockCoinGeckoQuote {
  assetId: string;
  /** CoinGecko coin id, such as `nvidia-xstock`. */
  coinId: string;
  /** Solana mint matched to the coin; ETFs come from a reviewed list without one. */
  mint?: string;
  /** Symbol of that token, such as NVDAx. */
  symbol?: string;
  /** Who issues that token, such as xStock or Ondo. */
  issuer?: string;
  priceUsd: number;
  change24hPct?: number;
  volume24hUsd?: number;
  marketCapUsd?: number;
  /** When CoinGecko last updated the price (ISO). */
  updatedAt?: string;
  /** Oren's reference price for the stock, when known. */
  stockPriceUsd?: number;
  /** Token price over the stock price, minus one, in percent. */
  gapPct?: number;
  /** The coin's CoinGecko page, for attribution. */
  url: string;
}

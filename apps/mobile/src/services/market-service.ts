import { apiRequest } from './api-client'
import { DEMO_MODE } from './config'
import { demoCandles, demoCoinGeckoQuote, demoStockDetail, demoStocks } from './demo-fixtures'
import type { ChartRange, MarketCandle, StockCharts, StockCoinGeckoQuote, StockDetail, StockSummary } from '@/types'

interface ApiStockSummary {
  id?: string
  assetId?: string
  ticker: string
  name: string
  logo?: string
  logoUrl?: string
  category?: StockSummary['category']
  price?: number
  priceUsd?: number
  priceChange24h?: number
  change24hPct?: number
  volume24h?: number
  volume24hUsd?: number
  liquidity?: number
  liquidityUsd?: number
  opportunityScore?: number
}

interface ApiStockDetail extends ApiStockSummary {
  sector?: string
  marketData?: StockDetail['marketData']
  variants?: StockDetail['variants']
}

export function getStock(assetId: string, signal?: AbortSignal): Promise<StockDetail> {
  if (DEMO_MODE) return Promise.resolve(demoStockDetail(assetId))
  return apiRequest<ApiStockDetail>(`/stocks/${encodeURIComponent(assetId)}`, { signal }).then(mapStockDetail)
}

export function getStockChart(assetId: string, range: ChartRange, signal?: AbortSignal): Promise<MarketCandle[]> {
  if (DEMO_MODE) return Promise.resolve(demoCandles(assetId, range))
  return apiRequest<{ candles: MarketCandle[] }>(`/stocks/${encodeURIComponent(assetId)}/chart`, {
    query: { range },
    signal,
  }).then((series) => series.candles)
}

/** Display series for up to 20 stocks in one request; ids that fail are left out. */
export function getStockCharts(assetIds: string[], range: ChartRange, signal?: AbortSignal): Promise<StockCharts> {
  if (DEMO_MODE) {
    return Promise.resolve(
      Object.fromEntries(
        assetIds.map((assetId) => [assetId, { assetId, ticker: assetId, range, candles: demoCandles(assetId, range) }]),
      ),
    )
  }
  return apiRequest<StockCharts>('/stocks/charts', { query: { ids: assetIds.join(','), range }, signal })
}

/** The stock's token as CoinGecko prices it, with its gap to the stock price. 404 when CoinGecko lists none. */
export function getStockCoinGecko(assetId: string, signal?: AbortSignal): Promise<StockCoinGeckoQuote> {
  if (DEMO_MODE) return Promise.resolve(demoCoinGeckoQuote(assetId))
  return apiRequest<StockCoinGeckoQuote>(`/stocks/${encodeURIComponent(assetId)}/coingecko`, { signal })
}

export function searchStocks(query: string, signal?: AbortSignal): Promise<StockSummary[]> {
  if (DEMO_MODE) {
    const q = query.toLowerCase()
    return Promise.resolve(demoStocks.filter((s) => `${s.ticker} ${s.name}`.toLowerCase().includes(q)))
  }
  return apiRequest<ApiStockSummary[]>('/stocks/search', { query: { q: query }, signal }).then((items) =>
    items.map(mapStockSummary),
  )
}

export function mapStockSummary(stock: ApiStockSummary): StockSummary {
  return {
    assetId: stock.assetId ?? stock.id ?? stock.ticker,
    ticker: stock.ticker,
    name: stock.name,
    logoUrl: stock.logoUrl ?? stock.logo,
    category: stock.category,
    priceUsd: stock.priceUsd ?? stock.price,
    change24hPct: stock.change24hPct ?? stock.priceChange24h,
    volume24hUsd: stock.volume24hUsd ?? stock.volume24h,
    liquidityUsd: stock.liquidityUsd ?? stock.liquidity,
    opportunityScore: stock.opportunityScore,
  }
}

export function mapStockDetail(stock: ApiStockDetail): StockDetail {
  return {
    ...mapStockSummary(stock),
    sector: stock.sector,
    marketData: stock.marketData,
    variants: stock.variants ?? [],
  }
}

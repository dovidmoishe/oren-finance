import type { Equity } from "../../api/types/equity";
import { isSectorId } from "../../api/types/sectors";
import { apiRequest } from "./api-client";
import type { InterestId, SectorId } from "./preferences-service";
import type { ChartInterval, ChartRange, MarketCandle, NewsItem, StockAnalysis, StockCharts, StockDetail, StockSummary, StocksPage } from "@/types";

interface ApiStockSummary {
  id?: string;
  assetId?: string;
  ticker: string;
  name: string;
  logo?: string;
  logoUrl?: string;
  category?: "equity" | "etf" | "index";
  price?: number;
  priceUsd?: number;
  priceChange24h?: number;
  change24hPct?: number;
  volume24h?: number;
  volume24hUsd?: number;
  liquidity?: number;
  liquidityUsd?: number;
  opportunityScore?: number;
}

interface ApiStocksPage {
  items: ApiStockSummary[];
  pagination: StocksPage["pagination"];
}

interface ApiStockDetail extends ApiStockSummary {
  sector?: Equity["sector"];
  sectorId?: Equity["sectorId"];
  symbols?: Equity["symbols"];
  aliases?: Equity["aliases"];
  description?: Equity["description"];
  platformFeeBps?: Equity["platformFeeBps"];
  marketData?: StockDetail['marketData'];
  variants: StockDetail["variants"];
}

interface ApiStockAnalysis {
  assetId: string;
  ticker: string;
  name?: string;
  opportunityScore: number;
  summary?: string;
  technicalBrief?: StockAnalysis["technicalBrief"];
  signals: StockAnalysis["signals"];
  highlights: string[];
  riskLabel?: StockAnalysis["riskLabel"];
  analyzedAt: string;
}

interface ApiNewsFeed {
  items: Array<Omit<NewsItem, "id"> & { id?: string }>;
}

export function getStocks(page = 1, limit = 20, signal?: AbortSignal) {
  return apiRequest<ApiStocksPage>("/stocks", {
    query: { page, limit },
    signal,
  }).then((response): StocksPage => ({
    items: response.items.map(mapStockSummary),
    pagination: response.pagination,
  }));
}

export function searchStocks(query: string, signal?: AbortSignal) {
  return apiRequest<ApiStockSummary[]>("/stocks/search", {
    query: { q: query },
    signal,
  }).then((stocks) => stocks.map(mapStockSummary));
}

export function getStock(assetId: string, signal?: AbortSignal) {
  return apiRequest<ApiStockDetail>(`/stocks/${assetId}`, { signal }).then(mapStockDetail);
}

export interface LandingSnapshot {
  retrievedAt: string;
  stale: boolean;
  data: {
    source: string;
    stocks: { assetId: string; ticker: string; name: string; price: number; priceChange24h: number }[];
    candles: MarketCandle[];
    analysis: StockAnalysis;
  };
}

/** The landing page's sample market data. Gives up after 12 seconds so the demo can fall back. */
export function getLandingSnapshot(signal?: AbortSignal): Promise<LandingSnapshot> {
  // Not AbortSignal.any: older Safari versions on the landing page lack it.
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), 12_000);
  const cancel = () => deadline.abort(signal?.reason);
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) cancel();
  return apiRequest<LandingSnapshot>("/markets/landing-snapshot", { signal: deadline.signal }).finally(() => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  });
}


export function getStockChart(assetId: string, range: ChartRange, signal?: AbortSignal, interval?: ChartInterval) {
  return apiRequest<{ candles: MarketCandle[] }>(`/stocks/${assetId}/chart`, {
    query: { range, interval },
    signal,
  }).then((series) => series.candles);
}

export function getStockCharts(ids: string[], range: ChartRange, signal?: AbortSignal, interval?: ChartInterval) {
  return apiRequest<StockCharts>("/stocks/charts", {
    query: { ids: ids.join(","), range, interval },
    signal,
  });
}

export function getStockAnalysis(assetId: string, signal?: AbortSignal) {
  return apiRequest<ApiStockAnalysis>(`/stocks/${assetId}/analysis`, { signal }).then(
    (analysis): StockAnalysis => analysis,
  );
}

export function getStockNews(assetId: string, signal?: AbortSignal) {
  return apiRequest<ApiNewsFeed>(`/stocks/${assetId}/news`, { signal }).then((feed) =>
    feed.items.map((item, index) => ({
      ...item,
      id: item.id ?? `${assetId}-${item.publishedAt}-${index}`,
    })),
  );
}

type ForYouState = "no_preferences" | "no_matches" | "ready";
export type MarketForYouResult = {
  state: ForYouState;
  items: Array<StockSummary & { sectorId: SectorId | null; interestId?: InterestId }>;
};

export async function getMarketForYou(getAccessToken: () => Promise<string | null>, signal: AbortSignal): Promise<MarketForYouResult> {
  const token = await getAccessToken();
  signal.throwIfAborted();
  if (!token) throw new Error("Sign in to see personalized stocks");
  const result = await apiRequest<{ state: ForYouState; items: Array<ApiStockSummary & { sectorId: SectorId | null; interestId?: InterestId }> }>("/markets/for-you", {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal,
  });
  return {
    state: result.state,
    items: result.items.map((stock) => ({ ...mapStockSummary(stock), sectorId: stock.sectorId, interestId: stock.interestId })),
  };
}

export function getTrendingStocks(signal?: AbortSignal) {
  return apiRequest<ApiStockSummary[]>("/markets/trending", { signal }).then((stocks) => stocks.map(mapStockSummary));
}

export function getMarketOpportunities(signal?: AbortSignal) {
  return apiRequest<ApiStockSummary[]>("/markets/opportunities", { signal }).then((stocks) => stocks.map(mapStockSummary));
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
  };
}

function optionalStrings(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value.flatMap((item) => (typeof item === "string" && item.trim() ? [item.trim()] : []));
  return items.length ? items : undefined;
}

export function mapStockDetail(stock: ApiStockDetail): StockDetail {
  const symbols = optionalStrings(stock.symbols);
  const aliases = optionalStrings(stock.aliases);
  const description = typeof stock.description === "string" && stock.description.trim() ? stock.description.trim() : undefined;
  const sectorId = typeof stock.sectorId === "string" && stock.sectorId.trim() ? stock.sectorId.trim() : undefined;
  const platformFeeBps = typeof stock.platformFeeBps === "number" && Number.isInteger(stock.platformFeeBps) ? stock.platformFeeBps : undefined;
  return {
    ...mapStockSummary(stock),
    sector: stock.sector,
    marketData: stock.marketData,
    variants: stock.variants ?? [],
    ...(symbols ? { symbols } : {}),
    ...(aliases ? { aliases } : {}),
    ...(description ? { description } : {}),
    ...(isSectorId(sectorId) ? { sectorId } : {}),
    ...(platformFeeBps !== undefined ? { platformFeeBps } : {}),
  };
}

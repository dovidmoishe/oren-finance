"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { queryKeys } from "@/lib/query/keys";
import { createSparklineBatcher } from "@/services/chart-batch";
import { getMarketForYou, getMarketOpportunities, getStocks, getTrendingStocks, searchStocks } from "@/services/market-service";
import type { StockSummary, StocksPage } from "@/types";

export const STOCKS_PAGE_SIZE = 20;

/** Pages can overlap while prices move; a later row for the same stock updates the earlier one in place. */
export function mergeStockPages(pages: readonly StocksPage[]): StockSummary[] {
  const byId = new Map<string, StockSummary>();
  for (const page of pages) {
    for (const stock of page.items) byId.set(stock.assetId, { ...byId.get(stock.assetId), ...stock });
  }
  return [...byId.values()];
}

/** The market directory, 20 stocks per page, loaded further as the list scrolls. */
export function useMarketStocks() {
  const query = useInfiniteQuery({
    queryKey: queryKeys.market.stocks(),
    queryFn: ({ pageParam, signal }) => getStocks(pageParam, STOCKS_PAGE_SIZE, signal),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => (last.pagination.hasMore ? pages.length + 1 : undefined),
  });
  const stocks = useMemo(() => mergeStockPages(query.data?.pages ?? []), [query.data]);
  return { ...query, stocks };
}

/** Optional featured cards: a failure leaves them out rather than failing the page. */
export function useTrendingStocks() {
  return useQuery({ queryKey: queryKeys.market.trending(), queryFn: ({ signal }) => getTrendingStocks(signal) });
}

export function useMarketOpportunities() {
  return useQuery({ queryKey: queryKeys.market.opportunities(), queryFn: ({ signal }) => getMarketOpportunities(signal) });
}

/** Search results for an already debounced, trimmed query; an empty query does not search. */
export function useStockSearch(query: string) {
  return useQuery({
    queryKey: queryKeys.market.search(query),
    queryFn: ({ signal }) => searchStocks(query, signal),
    enabled: query.length > 0,
  });
}

const readSparkline = createSparklineBatcher();

/** A stock's last 24 hours for its sparkline, fetched once the row is on screen. */
export function useSparkline(assetId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.market.sparkline(assetId),
    queryFn: ({ signal }) => readSparkline(assetId, signal),
    enabled,
  });
}

/** Stocks matching the account's saved interests. Fresh on every visit, as the picks follow preferences. */
export function useMarketForYou(userId: string, getAccessToken: () => Promise<string | null>) {
  return useQuery({
    queryKey: queryKeys.market.forYou(userId),
    queryFn: ({ signal }) => getMarketForYou(getAccessToken, signal),
    staleTime: 0,
  });
}

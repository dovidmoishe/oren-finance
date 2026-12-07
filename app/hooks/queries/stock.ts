"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { queryKeys } from "@/lib/query/keys";
import { MessageKeyError } from "@/i18n/i18n";
import { getStock, getStockAnalysis, getStockChart, getStockNews } from "@/services/market-service";
import { getStockResearch } from "@/services/research-service";
import type { ChartInterval, ChartRange, StockDetail } from "@/types";

/**
 * One stock's detail. `initialStock` is the copy the server rendered for the
 * page; it shows at once and is refetched straight away, because the server
 * copy may be minutes old.
 */
export function useStockDetail(assetId: string, initialStock?: StockDetail) {
  return useQuery({
    queryKey: queryKeys.stock.detail(assetId),
    queryFn: ({ signal }) => getStock(assetId, signal),
    initialData: initialStock,
    initialDataUpdatedAt: 0,
  });
}

/** Candles for the chosen range; the previous range stays drawn while the next one loads. */
export function useStockChart(assetId: string, range: ChartRange, interval?: ChartInterval) {
  return useQuery({
    queryKey: queryKeys.stock.chart(assetId, range, interval),
    queryFn: ({ signal }) => getStockChart(assetId, range, signal, interval),
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[1] === assetId ? previous : undefined),
  });
}

export function useStockAnalysis(assetId: string) {
  return useQuery({
    queryKey: queryKeys.stock.analysis(assetId),
    queryFn: ({ signal }) => getStockAnalysis(assetId, signal),
  });
}

export function useStockNews(assetId: string) {
  return useQuery({
    queryKey: queryKeys.stock.news(assetId),
    queryFn: ({ signal }) => getStockNews(assetId, signal),
  });
}

/** Reloads everything shown for one stock, e.g. from the refresh button or after a trade. */
export function useRefreshStock(assetId: string) {
  const client = useQueryClient();
  return useCallback(
    () => client.invalidateQueries({ queryKey: ["stock", assetId] }).then(() => undefined),
    [assetId, client],
  );
}

/** The asset id in a `/app/stocks/:assetId` path, if the page is a stock page. */
export function stockIdFromPath(pathname: string | null | undefined) {
  const match = /^\/app\/stocks\/([^/]+)\/?$/.exec(pathname ?? "");
  if (!match) return undefined;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    // A malformed escape is not a stock id; treat the page as not a stock page.
    return undefined;
  }
}

/**
 * The stock the current page shows, read from the cache the stock page fills.
 * It never fetches on its own: outside a stock page, or before the page has
 * loaded it, there is no stock in view.
 */
export function useViewedStock(pathname: string | null | undefined) {
  const assetId = stockIdFromPath(pathname);
  const { data } = useQuery({
    queryKey: queryKeys.stock.detail(assetId ?? ""),
    queryFn: ({ signal }) => getStock(assetId ?? "", signal),
    enabled: false,
  });
  return assetId ? data : undefined;
}

/** Filings, writer views and Oren's read for one stock, for the signed-in wallet. */
export function useStockResearch(assetId: string, wallet: string | undefined, getAccessToken: () => Promise<string | null>) {
  return useQuery({
    queryKey: queryKeys.wallet.research(wallet ?? "", assetId),
    queryFn: async ({ signal }) => {
      const token = await getAccessToken();
      if (!token) throw new MessageKeyError("research.signInToLoad");
      return getStockResearch(assetId, wallet ?? "", token, signal);
    },
    enabled: Boolean(wallet),
  });
}

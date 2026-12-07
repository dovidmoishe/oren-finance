"use client";

import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import { getStockCharts } from "@/services/market-service";
import { stockLogos } from "./stock-logos";

/** The four stocks the landing draws from real daily closes. */
export const LANDING_STOCKS = [
  { id: "nvidia", ticker: "NVDA", name: "NVIDIA", logo: stockLogos.NVDA },
  { id: "apple", ticker: "AAPL", name: "Apple", logo: stockLogos.AAPL },
  { id: "microsoft", ticker: "MSFT", name: "Microsoft", logo: stockLogos.MSFT },
  { id: "tesla", ticker: "TSLA", name: "Tesla", logo: stockLogos.TSLA },
] as const;

export type LandingCloses = Record<string, { closes: number[]; times: string[]; from: string; to: string }>;

/** One year of daily closes for the landing stocks, in one request. */
export async function loadLandingCloses(signal?: AbortSignal): Promise<LandingCloses> {
  const charts = await getStockCharts(LANDING_STOCKS.map((stock) => stock.id), "1Y", signal, "1D");
  const next: LandingCloses = {};
  for (const stock of LANDING_STOCKS) {
    const candles = (charts[stock.id]?.candles ?? []).filter((candle) => Number.isFinite(candle.close));
    if (candles.length > 1) next[stock.id] = { closes: candles.map((candle) => candle.close), times: candles.map((candle) => candle.timestamp), from: candles[0].timestamp, to: candles.at(-1)!.timestamp };
  }
  return next;
}

/** The hero and the feature tiles share this one read; it is kept for the page's lifetime. */
export function useLandingCloses() {
  return useQuery({
    queryKey: queryKeys.landing.closes(),
    queryFn: ({ signal }) => loadLandingCloses(signal),
    staleTime: Infinity,
  });
}

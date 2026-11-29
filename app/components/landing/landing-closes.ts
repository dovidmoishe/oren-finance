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

let pending: Promise<LandingCloses> | undefined;

/** One year of daily closes for the landing stocks. The hero and the feature tiles share one request. */
export function loadLandingCloses(): Promise<LandingCloses> {
  pending ??= getStockCharts(LANDING_STOCKS.map((stock) => stock.id), "1Y", undefined, "1D")
    .then((charts) => {
      const next: LandingCloses = {};
      for (const stock of LANDING_STOCKS) {
        const candles = (charts[stock.id]?.candles ?? []).filter((candle) => Number.isFinite(candle.close));
        if (candles.length > 1) next[stock.id] = { closes: candles.map((candle) => candle.close), times: candles.map((candle) => candle.timestamp), from: candles[0].timestamp, to: candles.at(-1)!.timestamp };
      }
      return next;
    })
    .catch((error) => {
      pending = undefined;
      throw error;
    });
  return pending;
}

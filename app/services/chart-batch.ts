import type { MarketCandle, StockCharts } from "@/types";
import { getStockCharts } from "./market-service";

export const MAX_CHARTS_PER_BATCH = 20;
// Three full batches submit at most 60 reads to the API's 64-entry chart queue.
export const MAX_ACTIVE_BATCHES = 3;

type LoadCharts = (ids: string[], range: "1D", signal: AbortSignal) => Promise<StockCharts | undefined>;

/**
 * Collects the 24h sparkline reads made in one frame into `/stocks/charts`
 * calls of at most 20 ids, with at most three calls in flight. It only
 * batches: TanStack Query owns caching, sharing between rows and expiry.
 * A batch is cancelled once every read in it has been aborted.
 */
export function createSparklineBatcher(
  load: LoadCharts = getStockCharts,
  schedule: (flush: () => void) => void = (flush) => { requestAnimationFrame(flush); },
) {
  type Entry = {
    id: string;
    signal?: AbortSignal;
    resolve: (candles: MarketCandle[]) => void;
    reject: (error: unknown) => void;
  };
  const waiting = new Set<Entry>();
  const batches: Entry[][] = [];
  let scheduled = false;
  let active = 0;
  const abortError = () => new DOMException("Read cancelled", "AbortError");

  function pump() {
    while (active < MAX_ACTIVE_BATCHES && batches.length) {
      const entries = batches.shift()!.filter((entry) => !entry.signal?.aborted);
      if (!entries.length) continue;
      const controller = new AbortController();
      const cancel = () => {
        if (entries.every((entry) => entry.signal?.aborted)) controller.abort();
      };
      for (const entry of entries) entry.signal?.addEventListener("abort", cancel, { once: true });
      active++;
      void Promise.resolve().then(() => load(entries.map((entry) => entry.id), "1D", controller.signal)).then(
        (series) => {
          for (const entry of entries) {
            const candles = series?.[entry.id]?.candles;
            if (candles) entry.resolve(candles);
            else entry.reject(new Error("Chart unavailable"));
          }
        },
        (error: unknown) => { for (const entry of entries) entry.reject(error); },
      ).finally(() => {
        for (const entry of entries) entry.signal?.removeEventListener("abort", cancel);
        active--;
        pump();
      });
    }
  }

  function flush() {
    scheduled = false;
    const entries = [...waiting];
    waiting.clear();
    for (let index = 0; index < entries.length; index += MAX_CHARTS_PER_BATCH) {
      batches.push(entries.slice(index, index + MAX_CHARTS_PER_BATCH));
    }
    pump();
  }

  return function readSparkline(id: string, signal?: AbortSignal): Promise<MarketCandle[]> {
    return new Promise<MarketCandle[]>((resolve, reject) => {
      if (signal?.aborted) { reject(abortError()); return; }
      const entry: Entry = { id, signal, resolve, reject };
      const abort = () => {
        waiting.delete(entry);
        reject(abortError());
      };
      signal?.addEventListener("abort", abort, { once: true });
      entry.resolve = (candles) => { signal?.removeEventListener("abort", abort); resolve(candles); };
      entry.reject = (error) => { signal?.removeEventListener("abort", abort); reject(error); };
      waiting.add(entry);
      if (!scheduled) { scheduled = true; schedule(flush); }
    });
  };
}

import { describe, expect, it } from "vitest";
import { createSparklineBatcher } from "@/services/chart-batch";
import type { StockCharts } from "@/types";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function fixture(provider?: (ids: string[], signal: AbortSignal) => Promise<StockCharts> | StockCharts) {
  const calls: Array<{ ids: string[]; range: string; signal: AbortSignal }> = [];
  const frames: Array<() => void> = [];
  const read = createSparklineBatcher(
    async (ids, range, signal) => {
      calls.push({ ids: [...ids], range, signal });
      return provider ? provider(ids, signal) : Object.fromEntries(ids.map((id) => [id, { assetId: id, ticker: id, range: "1D", candles: [] }])) as StockCharts;
    },
    (flush) => { frames.push(flush); },
  );
  const frame = async () => {
    await tick();
    frames.splice(0).forEach((flush) => flush());
    await tick();
  };
  return { read, calls, frame };
}

const candles = (close: number) => ({ candles: [{ timestamp: "2026-12-07T00:00:00Z", open: close, high: close, low: close, close }] });

describe("sparkline batching", () => {
  it("collects one frame of reads into a single 24h charts request", async () => {
    const { read, calls, frame } = fixture((ids) => Object.fromEntries(ids.filter((id) => id !== "broken").map((id) => [id, candles(10)])) as StockCharts);
    const ok = read("nvidia");
    const failed = expect(read("broken")).rejects.toThrow("Chart unavailable");
    await frame();
    await expect(ok).resolves.toEqual(candles(10).candles);
    await failed;
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ ids: ["nvidia", "broken"], range: "1D" });
  });

  it("never fetches a read abandoned before its frame", async () => {
    const { read, calls, frame } = fixture();
    const controller = new AbortController();
    const abandoned = expect(read("abandoned", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    await abandoned;
    await frame();
    expect(calls).toHaveLength(0);
  });

  it("cancels the shared request only when every read in the batch is aborted", async () => {
    const { read, calls, frame } = fixture((_ids, signal) => new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("cancelled", "AbortError")));
    }));
    const a = new AbortController();
    const b = new AbortController();
    const first = expect(read("nvidia", a.signal)).rejects.toMatchObject({ name: "AbortError" });
    const second = expect(read("tesla", b.signal)).rejects.toMatchObject({ name: "AbortError" });
    await frame();
    a.abort();
    await first;
    expect(calls[0].signal.aborted).toBe(false);
    b.abort();
    await second;
    expect(calls[0].signal.aborted).toBe(true);
  });

  it("sends at most three batches of 20 at once, to fit the API's chart queue", async () => {
    const releases: Array<() => void> = [];
    const { read, calls, frame } = fixture((ids) => new Promise((resolve) => {
      releases.push(() => resolve(Object.fromEntries(ids.map((id) => [id, { assetId: id, ticker: id, range: "1D", candles: [] }])) as StockCharts));
    }));
    const reads = Array.from({ length: 100 }, (_, index) => read(`stock-${index}`));
    await frame();
    expect(calls).toHaveLength(3);
    expect(calls.every((call) => call.ids.length === 20)).toBe(true);
    releases.splice(0).forEach((release) => release());
    await tick();
    expect(calls).toHaveLength(5);
    releases.splice(0).forEach((release) => release());
    await Promise.all(reads);
  });
});

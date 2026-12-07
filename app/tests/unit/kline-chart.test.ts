import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCandleData, buildLineData, chartPeriod, type MarketCandlePoint } from "@/components/charts/kline-data";
import { createKlineChart } from "@/components/charts/kline-engine";

const candle = (timestamp: string, close = 12, extra: Partial<MarketCandlePoint> = {}): MarketCandlePoint =>
  ({ timestamp, open: 10, high: 14, low: 9, close, ...extra });

describe("kline data", () => {
  it("keeps milliseconds, deduplicates, sorts and drops malformed candles", () => {
    const bars = buildCandleData([
      candle("2026-11-02T12:00:00.500Z"), candle("2026-11-01T12:00:00Z"),
      candle("2026-11-02T12:00:00.500Z", 13, { volume: 0 }),
      candle("invalid"), candle("2026-11-03", Infinity), candle("2026-11-04", 12, { high: 11 }),
      candle("2026-11-05", 12, { low: 11 }),
    ]);
    expect(bars).toHaveLength(2);
    expect(bars[0].timestamp).toBe(Date.parse("2026-11-01T12:00:00Z"));
    expect(bars[1].timestamp).toBe(Date.parse("2026-11-02T12:00:00.500Z"));
    expect(bars[1].close).toBe(13);
    expect(bars[1].volume).toBe(0);
    expect("volume" in bars[0]).toBe(false);
  });

  it("never fabricates a zero volume and keeps actual portfolio values", () => {
    for (const volume of [undefined, NaN, Infinity, -1]) {
      const [bar] = buildCandleData([candle("2026-11-01", 12, { volume })]);
      expect("volume" in bar).toBe(false);
    }
    const bars = buildLineData([{ timestamp: "2026-11-01", value: -10 }, { timestamp: "bad", value: 1 }, { timestamp: "2026-11-02", value: NaN }]);
    expect(bars).toHaveLength(1);
    expect(bars[0].close).toBe(-10);
    expect("volume" in bars[0]).toBe(false);
  });

  it("maps ranges and intervals to chart periods", () => {
    expect(chartPeriod("7D")).toEqual({ type: "hour", span: 4 });
    expect(chartPeriod("24H")).toEqual({ type: "hour", span: 1 });
    expect(chartPeriod("1Y")).toEqual({ type: "day", span: 1 });
    expect(chartPeriod("7D", "15m")).toEqual({ type: "minute", span: 15 });
    expect(chartPeriod("7D", "1H")).toEqual({ type: "hour", span: 1 });
  });
});

type Call = [string, ...unknown[]];
type Overlay = { onDrawEnd?: () => void };
type Indicator = { name: string; calcParams?: number[] };
type Styles = { grid: { horizontal: { color: string } }; xAxis: { tickText: { color: string } }; crosshair: { horizontal: { text: { backgroundColor: string } } }; overlay: { text: { backgroundColor: string } } };
type Loader = { getBars: (request: { type: string; callback: (...args: unknown[]) => void }) => void };

/** A fake klinecharts library and browser edges: microtasks, styles and resize observation. */
function harness() {
  const calls: Call[] = [];
  const tasks: Array<() => void> = [];
  const indicators = new Map<string, Indicator>();
  const drawings = new Map<string, Overlay>();
  let loader: Loader | undefined;
  let crosshair: ((event: { kLineData: unknown }) => void) | undefined;
  let disconnected = false;
  let drawingId = 0;
  let palette = "#123456";
  vi.stubGlobal("queueMicrotask", (task: () => void) => tasks.push(task));
  vi.stubGlobal("getComputedStyle", () => ({ fontFamily: "sans-serif", getPropertyValue: () => palette }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() { disconnected = true; } });
  const chart = {
    setSymbol: (symbol: unknown) => calls.push(["symbol", symbol]),
    setPeriod: (period: unknown) => calls.push(["period", period]),
    setStyles: (styles: unknown) => calls.push(["styles", styles]),
    subscribeAction: (_name: string, callback: typeof crosshair) => { crosshair = callback; },
    unsubscribeAction: (...args: unknown[]) => calls.push(["unsubscribe", ...args]),
    getSize: () => ({ width: 600 }),
    setBarSpace: (value: unknown) => calls.push(["space", value]),
    setOffsetRightDistance() {}, scrollToRealTime() {}, resize() {},
    setDataLoader: (value: Loader) => { loader = value; },
    getIndicators: ({ name }: { name: string }) => (indicators.has(name) ? [indicators.get(name)] : []),
    createIndicator: (value: Indicator) => { indicators.set(value.name, value); calls.push(["indicator", value]); },
    removeIndicator: ({ name }: { name: string }) => indicators.delete(name),
    setPaneOptions() {},
    createOverlay: (value: Overlay) => { const id = `drawing-${++drawingId}`; drawings.set(id, value); return id; },
    removeOverlay: (filter?: { id: string }) => (filter ? drawings.delete(filter.id) : drawings.clear()),
  };
  const library = { init: () => chart, registerLocale() {}, dispose: () => calls.push(["dispose"]) };
  let selectedBar: unknown;
  // The fake implements only what the engine calls, not the full klinecharts surface.
  const session = createKlineChart(library as unknown as Parameters<typeof createKlineChart>[0], { clientWidth: 600 } as HTMLElement, {
    symbol: "NVDA", locale: "en", timeZone: "UTC", labels: {}, technical: true,
    onCrosshair: (bar: unknown) => { selectedBar = bar; },
    onDrawingEnd: () => calls.push(["drawingEnd"]),
  } as unknown as Parameters<typeof createKlineChart>[2]);
  return {
    session, calls, indicators, drawings, tasks,
    setPalette: (value: string) => { palette = value; },
    get loader() { return loader!; },
    get disconnected() { return disconnected; },
    crosshair: (bar: unknown) => { crosshair?.({ kLineData: bar }); return selectedBar; },
    lastStyles: () => calls.filter((call) => call[0] === "styles").at(-1)![1] as Styles,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("kline engine", () => {
  it("delivers the selected window once, closes pagination and guards disposal", () => {
    const h = harness();
    const bars = buildCandleData([candle("2026-11-01")]);
    h.session.update(bars, "7D");
    const replies: unknown[][] = [];
    h.loader.getBars({ type: "init", callback: (...args) => replies.push(args) });
    expect(replies).toHaveLength(0);
    h.tasks.shift()!();
    expect(replies[0][0]).toBe(bars);
    expect(replies[0][1]).toBe(false);
    h.loader.getBars({ type: "forward", callback: (...args) => replies.push(args) });
    h.tasks.shift()!();
    expect(replies[1][0]).toHaveLength(0);
    const late = vi.fn();
    h.loader.getBars({ type: "init", callback: late });
    h.session.dispose();
    h.tasks.shift()!();
    expect(late).not.toHaveBeenCalled();
    expect(h.disconnected).toBe(true);
    expect(h.calls.filter((call) => call[0] === "dispose")).toHaveLength(1);
  });

  it("keeps drawings across mode and theme changes, respects volume and never duplicates indicators", () => {
    const h = harness();
    h.session.setIndicators(["MA", "VOL", "RSI"], false);
    expect([...h.indicators.keys()]).toEqual(["MA", "RSI"]);
    expect(h.indicators.get("MA")?.calcParams).toEqual([20, 50]);
    h.session.setIndicators(["MA", "VOL", "RSI"], true);
    expect(h.calls.filter((call) => call[0] === "indicator" && (call[1] as Indicator).name === "MA")).toHaveLength(1);
    h.session.draw("segment");
    const [[id, drawing]] = [...h.drawings];
    drawing.onDrawEnd?.();
    h.session.setMode("candles");
    h.session.setMode("line");
    h.session.updateColors();
    expect(h.lastStyles().grid.horizontal.color).toBe("#123456");
    expect(h.lastStyles().xAxis.tickText.color).toBe("#123456");
    h.setPalette("#abcdef");
    h.session.updateColors();
    const dark = h.lastStyles();
    expect(dark.grid.horizontal.color).toBe("#abcdef");
    expect(dark.xAxis.tickText.color).toBe("#abcdef");
    expect(dark.crosshair.horizontal.text.backgroundColor).toBe("#abcdef");
    expect(dark.overlay.text.backgroundColor).toBe("#abcdef");
    expect(h.drawings.has(id)).toBe(true);
    h.session.setIndicators(["MACD"], true);
    expect([...h.indicators.keys()]).toEqual(["MACD"]);
    const bar = { timestamp: 1, close: 12 };
    expect(h.crosshair(bar)).toBe(bar);
    h.session.draw("horizontalStraightLine");
    h.session.cancelDrawing();
    expect(h.drawings.size).toBe(1);
    h.session.clearDrawings();
    expect(h.drawings.size).toBe(0);
  });
});

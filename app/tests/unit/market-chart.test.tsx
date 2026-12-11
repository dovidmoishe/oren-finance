// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "./support/render";

/** The chart canvas is klinecharts; the test drives the engine's crosshair callback instead. */
const engine = vi.hoisted(() => ({ onCrosshair: undefined as ((bar: unknown) => void) | undefined }));
vi.mock("klinecharts", () => ({}));
vi.mock("@/components/charts/kline-engine", () => ({
  createKlineChart: (_library: unknown, _container: unknown, options: { onCrosshair: (bar: unknown) => void }) => {
    engine.onCrosshair = options.onCrosshair;
    const noop = () => {};
    return { update: noop, setMode: noop, setIndicators: noop, updateColors: noop, dispose: noop, cancelDrawing: noop, draw: noop, clearDrawings: noop, fit: noop };
  },
}));

import { MarketChart } from "@/components/charts/market-chart";

const candles = Array.from({ length: 100 }, (_, i) => ({ timestamp: new Date(Date.UTC(2026, 10, 1, i)).toISOString(), open: 10, high: 12, low: 9, close: 11, volume: 100 }));

function renderChart(props: Partial<ComponentProps<typeof MarketChart>> = {}) {
  const all = { technical: true, symbol: "NVDA", mode: "candles" as const, candleData: candles, activeRange: "7D" as const, interval: "1H" as const, onRangeChange: () => {}, ...props };
  const view = renderWithProviders(<MarketChart {...all} />);
  return { ...view, rerenderChart: (next: Partial<ComponentProps<typeof MarketChart>>) => view.rerender(<MarketChart {...all} {...next} />) };
}

describe("technical chart controls", () => {
  it("starts with indicators collapsed and requests the chosen candle interval", async () => {
    const onIntervalChange = vi.fn();
    renderChart({ onIntervalChange });
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    const intervals = screen.getByRole("group", { name: "Candle interval" });
    expect(screen.getByRole("button", { name: "1h" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "5m" }));
    expect(onIntervalChange).toHaveBeenCalledWith("5m");
    expect(intervals).toBeInTheDocument();
    const menu = screen.getByRole("button", { expanded: false, name: /Indicators/ });
    expect(menu).toHaveAttribute("aria-controls");
  });

  it("toggles indicators and keeps only one oscillator pane selected", async () => {
    renderChart();
    await userEvent.click(screen.getByRole("button", { expanded: false, name: /Indicators/ }));
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "RSI 14" })).toBeEnabled());
    expect(screen.getAllByRole("checkbox")).toHaveLength(6);
    for (const box of screen.getAllByRole("checkbox")) expect(box).not.toBeChecked();
    await userEvent.click(screen.getByRole("checkbox", { name: "RSI 14" }));
    expect(screen.getByRole("checkbox", { name: "RSI 14" })).toBeChecked();
    await userEvent.click(screen.getByRole("checkbox", { name: "MACD 12, 26, 9" }));
    expect(screen.getByRole("checkbox", { name: "RSI 14" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "MACD 12, 26, 9" })).toBeChecked();
  });
});

describe("portfolio line chart hover", () => {
  const first = "2026-11-01T12:00:00Z";
  const line = { technical: false, mode: "line" as const, showSummary: false, candleData: [], lineData: [{ timestamp: first, value: 12 }, { timestamp: "2026-11-02T12:00:00Z", value: 20 }] };

  it("shows the hovered observation, even with the summary hidden, and clears it on range change or leave", async () => {
    const { rerenderChart } = renderChart(line);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await waitFor(() => expect(engine.onCrosshair).toBeDefined());
    act(() => engine.onCrosshair?.({ timestamp: Date.parse(first), close: 12 }));
    const tooltip = screen.getByRole("status");
    expect(tooltip).toHaveTextContent("$12");
    expect(tooltip).toHaveTextContent("Nov 1, 2026");
    expect(tooltip).not.toHaveTextContent("$20");

    rerenderChart({ lineData: [{ timestamp: "2026-11-03T12:00:00Z", value: 30 }] });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    rerenderChart({});
    expect(screen.getByRole("status")).toBeInTheDocument();
    fireEvent.mouseLeave(screen.getByRole("img", { name: /chart/i }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MarketCandle, StockDetail as StockDetailData } from "@/types";
import { renderWithProviders } from "./support/render";

const market = vi.hoisted(() => ({
  getStock: vi.fn(),
  getStockChart: vi.fn(),
  getStockAnalysis: vi.fn(),
  getStockNews: vi.fn(),
}));

vi.mock("@/services/market-service", () => market);
vi.mock("@/hooks/use-rolling-number", () => ({ useRollingNumber: (value: number) => value }));
// The panels below the chart have their own tests; here they only report what they were given.
vi.mock("@/components/trading", () => ({ StockTradeTicket: ({ stock }: { stock: StockDetailData }) => <aside>Ticket for {stock.ticker}</aside> }));
vi.mock("@/components/charts", () => ({ MarketChart: () => null }));
vi.mock("@/components/charts/value-chart", () => ({
  ValueChart: ({ data, loading, onRangeChange }: { data: unknown[]; loading: boolean; onRangeChange: (range: string) => void }) => (
    <section aria-label="Price chart" aria-busy={loading}>
      {data.length} points
      <button onClick={() => onRangeChange("30D")} type="button">30D</button>
    </section>
  ),
}));
vi.mock("@/components/stock/price-alerts", () => ({ StockPriceAlerts: () => null }));
vi.mock("@/components/stock/stock-research", () => ({ StockResearchPanel: () => null }));
vi.mock("@/components/stock/stock-market-outlook", () => ({
  StockMarketOutlook: ({ analysisLoading, newsLoading }: { analysisLoading: boolean; newsLoading: boolean }) => (
    <p>{analysisLoading ? "Analysis loading" : "Analysis settled"} · {newsLoading ? "News loading" : "News settled"}</p>
  ),
}));

import { StockDetail } from "@/components/stock/stock-detail";

const spacex: StockDetailData = { assetId: "spacex", name: "SpaceX", ticker: "SPCX", logoUrl: "https://example.com/spacex.png", priceUsd: 100, change24hPct: 1, variants: [] };
const candles = (count: number): MarketCandle[] =>
  Array.from({ length: count }, (_, index) => ({ timestamp: `2026-12-0${index + 1}T00:00:00Z`, open: 1, high: 1, low: 1, close: 1 }));
const never = () => new Promise<never>(() => {});

beforeEach(() => {
  market.getStock.mockResolvedValue(spacex);
  market.getStockChart.mockResolvedValue(candles(2));
  market.getStockAnalysis.mockImplementation(never);
  market.getStockNews.mockImplementation(never);
});

describe("StockDetail", () => {
  it("shows the server-rendered title while the stock loads, then the stock with its logo", async () => {
    renderWithProviders(<StockDetail assetId="spacex" initialTitle="SpaceX (SPCX)" />);
    expect(screen.getByRole("heading", { name: "SpaceX (SPCX)" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "SpaceX" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "SpaceX logo" })).toHaveAttribute("src", "https://example.com/spacex.png");
    expect(screen.getByText("Ticket for SPCX")).toBeInTheDocument();
  });

  it("renders the stock and chart while optional analysis and news are still pending", async () => {
    renderWithProviders(<StockDetail assetId="spacex" />);
    expect(await screen.findByText("2 points")).toBeInTheDocument();
    expect(screen.getByText("Analysis loading · News loading")).toBeInTheDocument();
  });

  it("lists catalog token symbols under the title", async () => {
    const nvidia: StockDetailData = {
      ...spacex,
      assetId: "nvidia",
      name: "NVIDIA",
      ticker: "NVDA",
      symbols: ["NVDAx", "NVDAon", "NVDA"],
      variants: [
        { mint: "x", symbol: "NVDAx", name: "NVIDIA xStock", tradable: true },
        { mint: "ondo", symbol: "NVDAon", name: "NVIDIA (Ondo Tokenized)", tradable: true },
      ],
    };
    market.getStock.mockResolvedValue(nvidia);
    renderWithProviders(<StockDetail assetId="nvidia" initialStock={nvidia} />);
    expect(screen.getByRole("heading", { name: "NVIDIA" })).toBeInTheDocument();
    expect(await screen.findByText("Token symbols: NVDAx, NVDAon and NVDA")).toBeInTheDocument();
  });

  it("shows the server's copy at once and still refreshes it", async () => {
    market.getStock.mockResolvedValue({ ...spacex, name: "SpaceX Live" });
    renderWithProviders(<StockDetail assetId="spacex" initialStock={spacex} initialTitle="SpaceX (SPCX)" />);
    expect(screen.getByRole("heading", { name: "SpaceX" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "SpaceX Live" })).toBeInTheDocument();
    expect(market.getStock).toHaveBeenCalledTimes(1);
  });

  it("shows the request's own error and retries it", async () => {
    market.getStock.mockRejectedValueOnce(new Error("Provider unavailable"));
    renderWithProviders(<StockDetail assetId="spacex" />);
    expect(await screen.findByText("Stock unavailable")).toBeInTheDocument();
    expect(screen.getByText("Provider unavailable")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByRole("heading", { name: "SpaceX" })).toBeInTheDocument();
  });

  it("keeps the current range drawn until the next range arrives", async () => {
    let release!: (value: MarketCandle[]) => void;
    renderWithProviders(<StockDetail assetId="spacex" />);
    expect(await screen.findByText("2 points")).toBeInTheDocument();
    market.getStockChart.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    await userEvent.click(screen.getByRole("button", { name: "30D" }));
    expect(screen.getByText("2 points")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Price chart" })).toHaveAttribute("aria-busy", "true");
    expect(market.getStockChart).toHaveBeenLastCalledWith("spacex", "1M", expect.any(AbortSignal), "1H");
    release(candles(5));
    await waitFor(() => expect(screen.getByText("5 points")).toBeInTheDocument());
  });
});

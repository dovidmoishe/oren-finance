// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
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
  ValueChart: ({ data, loading, onRangeChange, heading, actions, footer }: { data: unknown[]; loading: boolean; onRangeChange: (range: string) => void; heading?: ReactNode; actions?: ReactNode; footer?: ReactNode }) => (
    <section aria-label="Price chart" aria-busy={loading}>
      {heading}
      {actions}
      {data.length} points
      {["24H", "30D"].map((range) => <button key={range} onClick={() => onRangeChange(range)} type="button">{range}</button>)}
      {footer}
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
const candles = (count: number, firstClose = 1): MarketCandle[] =>
  Array.from({ length: count }, (_, index) => {
    const close = index === 0 ? firstClose : 1;
    return { timestamp: `2026-12-0${index + 1}T00:00:00Z`, open: close, high: close, low: close, close };
  });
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

  // Catches the 24h change shown beside a chart of another range, the price shown twice, or the
  // change measured from Pro's interval candles, which cover a fixed count of intervals (200
  // hours at 1h) rather than the range the label names.
  it("shows the price once with one change figure, for the chosen range", async () => {
    market.getStockChart.mockImplementation(async (_id: string, _range: string, _signal: AbortSignal, interval?: string) => (
      interval ? candles(2, 50) : candles(2, 80)
    ));
    renderWithProviders(<StockDetail assetId="spacex" />);
    expect(await screen.findByText("+$20.00 (+25.00%)")).toBeInTheDocument();
    expect(screen.getByText("past week")).toBeInTheDocument();
    expect(screen.queryByText(/\+1\.00%/)).not.toBeInTheDocument();
    expect(screen.getAllByText("$100.00")).toHaveLength(1);

    await userEvent.click(screen.getByRole("button", { name: "Pro" }));
    await waitFor(() => expect(market.getStockChart).toHaveBeenCalledWith("spacex", "1W", expect.any(AbortSignal), "1H"));
    expect(screen.getByText("+$20.00 (+25.00%)")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Pro" }));

    await userEvent.click(screen.getByRole("button", { name: "24H" }));
    expect(await screen.findByText("+$0.99 (+1.00%)")).toBeInTheDocument();
    expect(screen.getByText("past 24 hours")).toBeInTheDocument();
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
    // The week's change is not relabelled as the month's while the month loads.
    expect(screen.getByText("past month").parentElement).toHaveTextContent(/^— past month$/);
    // The simple chart asks for the whole month, not a fixed count of hourly candles.
    expect(market.getStockChart).toHaveBeenLastCalledWith("spacex", "1M", expect.any(AbortSignal), undefined);
    release(candles(5));
    await waitFor(() => expect(screen.getByText("5 points")).toBeInTheDocument());
  });
});

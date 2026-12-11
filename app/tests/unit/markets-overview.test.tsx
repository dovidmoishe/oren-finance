// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StockSummary, StocksPage } from "@/types";
import { renderWithProviders } from "./support/render";

const market = vi.hoisted(() => ({
  getStocks: vi.fn(),
  searchStocks: vi.fn(),
  getTrendingStocks: vi.fn(),
  getMarketOpportunities: vi.fn(),
  getStockCharts: vi.fn(),
  getMarketForYou: vi.fn(),
}));
const visibility = vi.hoisted(() => ({ visible: false }));

vi.mock("@/services/market-service", () => market);
vi.mock("@/hooks/use-element-visible", () => ({ useElementVisible: () => visibility.visible }));
vi.mock("next/dynamic", () => ({
  default: () => function FeedbackModal({ initialSubject }: { initialSubject: string }) {
    return <div role="dialog">{initialSubject}</div>;
  },
}));

import { MarketsOverview } from "@/components/markets/markets-overview";

const stock = (assetId: string): StockSummary => ({ assetId, ticker: assetId.toUpperCase(), name: `${assetId} Inc`, priceUsd: 10, change24hPct: 1 });
const page = (ids: string[], hasMore: boolean, number = 1): StocksPage => ({
  items: ids.map(stock),
  pagination: { page: number, limit: 20, total: 0, totalPages: 0, hasMore },
});

/** Fires the load-more sentinel the way scrolling it into view would. */
let observers: Array<{ callback: IntersectionObserverCallback; target?: Element; disconnected: boolean }> = [];

beforeEach(() => {
  observers = [];
  visibility.visible = false;
  vi.stubGlobal("IntersectionObserver", class {
    entry: (typeof observers)[number];
    constructor(callback: IntersectionObserverCallback) {
      this.entry = { callback, disconnected: false };
      observers.push(this.entry);
    }
    observe(target: Element) { this.entry.target = target; }
    disconnect() { this.entry.disconnected = true; }
  });
  market.getTrendingStocks.mockResolvedValue([]);
  market.getMarketOpportunities.mockResolvedValue([]);
  market.searchStocks.mockResolvedValue([]);
  market.getStockCharts.mockResolvedValue({});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const rowNames = () => screen.getAllByRole("link").map((link) => link.getAttribute("href")).filter((href) => href?.startsWith("/app/stocks/"));

describe("MarketsOverview", () => {
  it("pages through the directory and retries a failed page without skipping or duplicating stocks", async () => {
    market.getStocks
      .mockResolvedValueOnce(page(["a", "mcd"], true))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(page(["mcd", "next"], false, 2));
    renderWithProviders(<MarketsOverview />);

    expect(await screen.findByText("a Inc")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Load more stocks" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t load more stocks");

    await userEvent.click(screen.getByRole("button", { name: "Retry loading stocks" }));
    expect(await screen.findByText("All 3 stocks loaded")).toBeInTheDocument();
    expect(rowNames()).toEqual(["/app/stocks/a", "/app/stocks/mcd", "/app/stocks/next"]);
    expect(market.getStocks.mock.calls.map(([number]) => number)).toEqual([1, 2, 2]);
  });

  it("requests the next page once when the sentinel scrolls into view, and stops when all are loaded", async () => {
    market.getStocks.mockResolvedValueOnce(page(["a"], true)).mockResolvedValueOnce(page(["b"], false, 2));
    renderWithProviders(<MarketsOverview />);
    await screen.findByText("a Inc");
    const observer = observers.at(-1)!;
    act(() => {
      const entry = [{ isIntersecting: true }] as IntersectionObserverEntry[];
      observer.callback(entry, {} as IntersectionObserver);
      observer.callback(entry, {} as IntersectionObserver);
    });
    await screen.findByText("b Inc");
    expect(market.getStocks).toHaveBeenCalledTimes(2);
    expect(observers.every((item) => item.disconnected)).toBe(true);
  });

  it("searches after typing pauses and offers to request a missing stock", async () => {
    market.getStocks.mockResolvedValue(page(["a"], false));
    market.searchStocks.mockImplementation(async (query: string) => (query === "nvda" ? [stock("nvidia")] : []));
    renderWithProviders(<MarketsOverview />);
    await screen.findByText("a Inc");

    const input = screen.getByRole("searchbox", { name: "Search stocks" });
    fireEvent.change(input, { target: { value: "nv" } });
    fireEvent.change(input, { target: { value: "nvda" } });
    expect(await screen.findByText("nvidia Inc")).toBeInTheDocument();
    expect(screen.queryByText("a Inc")).not.toBeInTheDocument();
    expect(market.searchStocks).toHaveBeenCalledTimes(1);

    fireEvent.change(input, { target: { value: "Barclays" } });
    expect(await screen.findByText("No stocks found for “Barclays”.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Request this stock" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Barclays");

    fireEvent.change(input, { target: { value: "" } });
    expect(await screen.findByText("a Inc")).toBeInTheDocument();
  });

  it("shows that market data is unavailable when the first page fails", async () => {
    market.getStocks.mockRejectedValue(new Error("down"));
    renderWithProviders(<MarketsOverview />);
    expect(await screen.findByText("Market data is unavailable right now.")).toBeInTheDocument();
  });

  it("loads visible rows' sparklines in one batch and shows no data for a missing chart", async () => {
    market.getStocks.mockResolvedValue(page(["a", "broken"], false));
    market.getStockCharts.mockResolvedValue({
      a: { candles: [{ timestamp: "2026-12-07T00:00:00Z", open: 1, high: 1, low: 1, close: 1 }, { timestamp: "2026-12-07T01:00:00Z", open: 2, high: 2, low: 2, close: 2 }] },
    });
    const view = renderWithProviders(<MarketsOverview />);
    await screen.findByText("a Inc");
    expect(market.getStockCharts).not.toHaveBeenCalled();

    visibility.visible = true;
    view.rerender(<MarketsOverview />);
    expect(await screen.findByRole("img", { name: "A last 24 hours" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("No 24h data")).toBeInTheDocument());
    expect(market.getStockCharts).toHaveBeenCalledTimes(1);
    expect(market.getStockCharts.mock.calls[0].slice(0, 2)).toEqual([["a", "broken"], "1D"]);
  });
});

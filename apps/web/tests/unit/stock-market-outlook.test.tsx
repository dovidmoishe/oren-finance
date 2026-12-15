// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { filterStockNews } from "@/services/stock-news";
import type { NewsItem, StockAnalysis, StockDetail } from "@/types";
import { renderWithProviders } from "./support/render";

vi.mock("@/components/stock/technical-brief-panel", () => ({ TechnicalBriefPanel: () => null }));

import { StockMarketOutlook } from "@/components/stock/stock-market-outlook";

const nvidia = { assetId: "nvidia", name: "NVIDIA", ticker: "NVDA" };
const takeTwo = { assetId: "take-two-interactive", ticker: "TTWO", name: "Take-Two Interactive" };
const item = (headline: string, extra: Partial<NewsItem> = {}) =>
  ({ id: headline, headline, publishedAt: "2026-11-14T12:00:00Z", ...extra }) as NewsItem;

const downtrend = {
  opportunityScore: 46.31,
  riskLabel: "high",
  signals: { momentum7d: 2.222222, volatility30d: 7.111015 },
  technicalBrief: { regime: "downtrend", risks: ["Elevated daily ATR versus price."] },
  highlights: [],
} as unknown as StockAnalysis;

function renderOutlook(props: { stock?: Partial<StockDetail>; analysis?: StockAnalysis | null; news?: NewsItem[]; newsLoading?: boolean }) {
  const { stock = nvidia, analysis = downtrend, news = [], newsLoading } = props;
  return renderWithProviders(
    <StockMarketOutlook analysis={analysis ?? undefined} news={news} newsLoading={newsLoading} stock={stock as StockDetail} />,
  );
}

const text = () => document.body.textContent ?? "";

describe("stock news filter", () => {
  it("rejects partial company-name matches and keeps explicit stock coverage", () => {
    const irrelevant = item("XRP price prediction — These TWO factors can help altcoin reclaim $1.2-level");
    const relevant = [
      item("TTWO reports earnings"),
      item("Take Two Interactive announces results"),
      item("New release", { ticker: "ttwo" }),
      item("New filing", { assetId: takeTwo.assetId }),
    ];
    expect(filterStockNews([irrelevant, ...relevant], takeTwo)).toEqual(relevant);
    expect(filterStockNews([item("TTWOX reports results"), item("Interactive markets take off")], takeTwo)).toHaveLength(0);
  });
});

describe("StockMarketOutlook", () => {
  it("keeps the daily rally apart from the moving-average trend and 7-bar momentum", () => {
    renderOutlook({ stock: { ...nvidia, change24hPct: 22.764914 } });
    expect(screen.getByText(/NVDA is up 22\.76% over the past 24 hours\./)).toBeInTheDocument();
    expect(text()).toMatch(/The longer-term technical trend is downtrend/i);
    expect(screen.getByText("7-bar momentum")).toBeInTheDocument();
    expect(screen.getByText("+2.22%")).toBeInTheDocument();
    expect(screen.getByText("30-bar daily volatility")).toBeInTheDocument();
    expect(screen.getByText("No matching stories available from the connected feed.")).toBeInTheDocument();
    expect(text()).not.toContain("over the past week");
  });

  it("shows a missing daily change as unavailable, not zero", () => {
    renderOutlook({ stock: { ...nvidia, change24hPct: undefined } });
    expect(text()).toContain("longer-term technical trend");
    expect(screen.getByRole("meter", { name: "Opportunity" })).toBeInTheDocument();
    expect(text()).not.toContain("over the past 24 hours");
  });

  it("keeps the direction of negative and zero daily changes", () => {
    const { unmount } = renderOutlook({ stock: { ...nvidia, change24hPct: -4 } });
    expect(text()).toContain("NVDA is down 4.00% over the past 24 hours.");
    unmount();
    renderOutlook({ stock: { ...nvidia, change24hPct: 0 } });
    expect(text()).toContain("NVDA is up 0.00% over the past 24 hours.");
  });

  it("bounds the score to 100 and shows deterministic metrics", () => {
    const analysis = { opportunityScore: 120, signals: { momentum7d: 8.84, volatility30d: 2.27 }, highlights: [], analyzedAt: "2026-11-14T12:00:00Z", riskLabel: "moderate" } as unknown as StockAnalysis;
    renderOutlook({ stock: takeTwo, analysis, news: [item("XRP TWO factors")] });
    expect(screen.getByRole("heading", { name: "Market outlook" })).toBeInTheDocument();
    const meter = screen.getByRole("meter", { name: "Opportunity" });
    expect(meter).toHaveAttribute("aria-valuenow", "100");
    expect(within(meter).getByText("/ 100")).toBeInTheDocument();
    expect(screen.getByText("+8.84%")).toBeInTheDocument();
    expect(screen.getByText("2.27%")).toBeInTheDocument();
    expect(screen.getByText("View technical details")).toBeInTheDocument();
    expect(screen.queryByText("XRP TWO factors")).not.toBeInTheDocument();
  });

  it("invents no score without analysis and keeps unsafe news links unclickable", () => {
    renderOutlook({ stock: takeTwo, analysis: null, news: [item("TTWO earnings", { url: "javascript:alert(1)" })] });
    expect(screen.getByText("Analysis is currently unavailable.")).toBeInTheDocument();
    expect(screen.getByText("TTWO earnings")).toBeInTheDocument();
    expect(screen.queryByRole("meter")).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(text()).not.toContain("NaN");
  });

  it("links safe stories and drops the empty-state copy", () => {
    renderOutlook({ news: [item("NVIDIA reinstates CEO", { url: "https://example.com/story" })] });
    expect(screen.getByRole("link", { name: "NVIDIA reinstates CEO" })).toHaveAttribute("href", "https://example.com/story");
    expect(screen.queryByText(/No matching stories/)).not.toBeInTheDocument();
  });

  it("holds the loaded news layout while stories load, so nothing jumps", () => {
    const news = () => screen.getByRole("complementary");
    const { unmount } = renderOutlook({ stock: takeTwo, newsLoading: true });
    const loadingClass = news().className;
    expect(news()).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    expect(screen.queryByText(/No matching stories/)).not.toBeInTheDocument();
    unmount();

    const loaded = renderOutlook({ stock: takeTwo, news: [item("TTWO earnings")] });
    expect(news().className).toBe(loadingClass);
    expect(screen.getByText("TTWO earnings")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    loaded.unmount();

    renderOutlook({ stock: takeTwo, news: [item("Unrelated story")] });
    expect(screen.getByText(/No matching stories available/)).toBeInTheDocument();
    expect(news().className).not.toBe(loadingClass);
  });
});

// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StockResearch } from "@/types";
import { renderWithProviders } from "./support/render";

const auth = vi.hoisted(() => ({
  current: {} as { ready?: boolean; configured?: boolean; authenticated?: boolean; address?: string; open?: () => void; getAccessToken: () => Promise<string | null> },
}));
const research = vi.hoisted(() => ({ getStockResearch: vi.fn(), recordResearchSourceOpen: vi.fn() }));
vi.mock("@/components/auth/auth-context", () => ({ useOrenAuth: () => auth.current }));
vi.mock("@/services/research-service", () => research);
vi.mock("@/components/brand/oren-logo", () => ({ OrenLogo: () => null }));

import { CompanyFilings, StockResearchPanel } from "@/components/stock/stock-research";

const nvdaReport = {
  assetId: 'nvda', ticker: 'NVDA', name: 'NVIDIA',
  analysis: { available: true, observedAt: '2026-11-02', data: { summary: 'Range bound.', opportunityScore: 64 } },
  news: { available: true, data: [{ id: 'news-1', headline: 'Chip demand rises', url: 'https://example.com/news', publishedAt: '2026-11-01' }] },
  portfolio: { available: true, data: { allocationPercent: 12 } },
  opinions: { available: true, observedAt: '2026-11-02', data: { items: [{ author: 'Alice', source: 'Daily Tape', date: '2026-11-01', url: 'https://example.com/view', stance: 'BULLISH', action: 'ADD', summary: 'Demand is strong.' }], window: { from: '2026-10-01', to: '2026-11-01' }, mentionCount: 2, distinctAuthors: 1, coverage: 'thin', disagreement: false } },
  saved: { note: 'Watch valuation.', snapshot: { capturedAt: '2026-11-01', opinionCitations: [{ author: 'Alice', source: 'Daily Tape', date: '2026-11-01', url: 'https://example.com/view' }], newsCitations: [] } },
  changes: [{ kind: 'score', text: 'Oren Score rose 5 points.' }],
};

const appleReport = {
  assetId: 'apple',
  ticker: 'AAPL',
  name: 'Apple',
  analysis: { available: true, observedAt: '2026-11-02', data: { summary: 'Range bound.', opportunityScore: 64 } },
  news: { available: false },
  portfolio: { available: true, data: null },
  opinions: { available: false, reason: 'not_enabled' },
  company: {
    available: true,
    reason: 'stale',
    publishedAt: '2026-11-03',
    fetchedAt: '2026-11-08T14:00:00.000Z',
    data: {
      briefing: ['Derived FY2026 Q4 revenue is $114,477,000,000, from full-year minus Q1, Q2 and Q3.', 'Filing facts, not the Oren Score, not a recommendation.'],
      links: [{ label: 'bad', url: 'https://evil.example/buy' }],
      latestQuarter: {
        fiscalYear: 2026,
        fiscalQuarter: 4,
        start: '2026-06-28',
        end: '2026-09-26',
        derived: true,
        revenue: {
          available: true,
          display: '$114,477,000,000',
          value: 114477000000,
          derived: true,
          inputCitations: [{
            form: '10-K',
            filed: '2026-11-03',
            periodEnd: '2026-09-26',
            sourceUrl: 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/0000320193-26-000026-index.html',
          }, {
            form: '10-Q',
            filed: '2026-02-01',
            periodEnd: '2025-12-31',
            sourceUrl: 'https://www.sec.gov/Archives/edgar/data/320193/older-derived-input.html',
          }],
        },
        netIncome: { available: true, display: '$28,000,000,000', citation: { form: '10-K', filed: '2026-11-03', periodEnd: '2026-09-26', sourceUrl: 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/0000320193-26-000026-index.html' } },
        operatingMargin: { available: true, display: '32%' },
        revenueGrowth: { available: true, display: '15.06%' },
      },
      ttm: { start: '2025-09-28', end: '2026-09-26', revenue: { available: true, display: '$478,834,000,000' } },
      latestAnnual: { fiscalYear: 2026, start: '2025-09-28', end: '2026-09-26', revenue: { available: true, display: '$478,834,000,000' } },
      filings: [
        {
          form: '10-Q',
          filed: '2026-07-31',
          reportDate: '2026-06-27',
          accession: '0000320193-26-000020',
          sourceUrl: 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000020/0000320193-26-000020-index.html',
        },
        {
          form: '10-K',
          filed: '2026-11-03',
          reportDate: '2026-09-26',
          accession: '0000320193-26-000026',
          sourceUrl: 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/0000320193-26-000026-index.html',
        },
      ],
    },
  },
};

const secUrl = 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/0000320193-26-000026-index.html';
const fallbackReport = {
  assetId: 'apple',
  ticker: 'AAPL',
  name: 'Apple',
  analysis: { available: false },
  news: { available: false },
  portfolio: { available: false },
  opinions: { available: false },
  company: {
    available: false,
    reason: 'provider_unavailable',
    data: {
      briefing: [
        `Quarterly revenue is unavailable (not_comparable), [10-K filed 2026-02-20](${secUrl}) [ignore](https://evil.example/buy).`,
        'Filing facts, not the Oren Score, not a recommendation.',
      ],
      links: [],
      filings: [],
    },
  },
};

const signedIn = { ready: true, configured: true, authenticated: true, address: "owned", getAccessToken: async () => "token" };

/** Renders the panel and waits until `ready`, text only the loaded report shows, is on screen. */
async function renderReport(report: unknown, assetId: string, ready: string) {
  auth.current = signedIn;
  research.getStockResearch.mockResolvedValue(report as StockResearch);
  const view = renderWithProviders(<StockResearchPanel assetId={assetId} />);
  await screen.findByText(ready);
  return view.container.innerHTML;
}

function companySummary(data: Record<string, unknown>) {
  const company = { available: true, data: { briefing: [], filings: [], links: [], ...data } } as unknown as NonNullable<StockResearch["company"]>;
  const { container } = renderWithProviders(<CompanyFilings company={company} onOpenSource={() => {}} />);
  const html = container.innerHTML;
  return html.slice(0, html.indexOf("<details"));
}

beforeEach(() => {
  research.getStockResearch.mockReset();
});

describe("StockResearchPanel", () => {
  it("offers sign-in when signed out and waits for session restoration before showing it", async () => {
    const open = vi.fn();
    auth.current = { ready: true, configured: true, authenticated: false, open, getAccessToken: async () => null };
    const view = renderWithProviders(<StockResearchPanel assetId="nvda" />);
    expect(screen.getByText(/Sign in to see portfolio-aware research/)).toBeInTheDocument();
    expect(screen.queryByText(/Refresh research/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(research.getStockResearch).not.toHaveBeenCalled();

    auth.current = { ...auth.current, ready: false };
    view.rerender(<StockResearchPanel assetId="nvda" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByText(/Loading account/)).toBeInTheDocument();
  });

  it("renders distinct evidence, sources, saved thesis and changes", async () => {
    const html = await renderReport(nvdaReport, "nvda", "Chip demand rises");
    for (const label of ["Oren read", "Recent cited news", "Chip demand rises", "Covered", "Writer views", "Where they disagree"]) expect(html).toContain(label);
    for (const hidden of ["Your view", "Save view", "What changed", "View saved sources", "Watch valuation."]) expect(html).not.toContain(hidden);
    expect(html).toContain("https://example.com/view");
    expect(html).not.toContain("Company filings");
    expect(research.getStockResearch).toHaveBeenCalledWith("nvda", "owned", "token", expect.any(AbortSignal));
  });

  it("renders cited company filings without treating them as the score", async () => {
    const html = await renderReport(appleReport, "apple", "Company filings");
    expect(html).toContain("Company filings");
    expect(html).toContain("$114,477,000,000");
    expect(html).toContain("$114.48B");
    expect(html).toContain("<details");
    expect(html).toContain("Revenue: 10-K filed");
    expect(html).not.toContain("[0]");
    const summary = html.slice(html.indexOf("Company performance"), html.indexOf("<details"));
    for (const label of ["Profit", "Revenue growth", "Sales before expenses", "Left after all expenses", "Compared with the same quarter last year", "$114.48 billion"]) expect(summary).toContain(label);
    for (const label of ["TTM", "Operating margin", "derived", "[1]", "Source filings"]) expect(summary).not.toContain(label);
    const sourceDisclosure = html.slice(html.indexOf("Source filings"));
    expect(sourceDisclosure.match(/older-derived-input.html/g) ?? []).toHaveLength(1);
    for (const label of ["$478,834,000,000", "Latest quarter", "Trailing twelve months", "Full year", "View on SEC", 'target="_blank"', 'rel="noopener noreferrer"', "10-K", "10-Q", "Deterministic Oren Score"]) {
      expect(html).toContain(label);
    }
    expect(html.split("not a recommendation")).toHaveLength(2);
    expect(html).not.toContain("(https://www.sec.gov/");
    expect(html).toContain("https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/0000320193-26-000026-index.html");
    expect(html).not.toContain("https://evil.example/buy");
    expect(sourceDisclosure.indexOf("10-K")).toBeLessThan(sourceDisclosure.indexOf("10-Q"));
  });

  it("renders SEC markdown links in the filing fallback and drops other urls", async () => {
    const html = await renderReport(fallbackReport, "apple", "10-K filed 2026-02-20");
    expect(html).toContain(`href="${secUrl}"`);
    expect(html).toContain("10-K filed 2026-02-20");
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain("(https://www.sec.gov/");
    expect(html).not.toContain("https://evil.example/buy");
    expect(html.split("not a recommendation")).toHaveLength(2);
  });
});

describe("CompanyFilings", () => {
  it("keeps an annual-only report's period and growth comparison honest and shows losses clearly", () => {
    const html = companySummary({ latestAnnual: {
      fiscalYear: 2026, start: "2025-01-01", end: "2025-12-31",
      revenue: { available: true, display: "$2,000,000,000", value: 2000000000 },
      netIncome: { available: true, display: "-$28,000,000", value: -28000000 },
      revenueGrowth: { available: true, display: "-5%" },
    } });
    expect(html).toMatch(/Full year/);
    expect(html).toMatch(/Compared with the previous year/);
    expect(html).toMatch(/-\$28 million/);
    expect(html).not.toMatch(/Latest quarter|same quarter|TTM/);
  });

  it("explains a twelve-month-only report's comparison and does not fill missing profit", () => {
    const html = companySummary({ ttm: {
      start: "2025-01-01", end: "2025-12-31",
      revenue: { available: true, display: "$2,000,000,000", value: 2000000000 },
      netIncome: { available: false, value: 999 },
      revenueGrowth: { available: true, display: "5%" },
    } });
    expect(html).toMatch(/Trailing twelve months/);
    expect(html).toMatch(/Compared with the previous 12 months/);
    expect(html).toMatch(/Unavailable/);
    expect(html).not.toMatch(/999|Latest quarter|same quarter/);
  });
});

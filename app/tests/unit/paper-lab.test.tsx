// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PaperLab, PaperLabView, type PaperLabViewProps } from "@/components/paper/paper-lab";
import type { Translate } from "@/i18n/i18n";
import en from "@/i18n/messages/en.json";
import { combinedValue, isQuietRound, observationOutcome, paperFills, paperLabEnabled, switchOffReason, usdc } from "@/lib/paper-lab";
import { ApiError } from "@/services/api-client";
import type { PaperBenchmarkReport, PaperLabObservation } from "@/types/paper-lab";
import { renderWithProviders } from "./support/render";

const requestPaperBenchmark = vi.hoisted(() => vi.fn());
vi.mock("@/services/paper-lab-service", () => ({ requestPaperBenchmark }));

const t = createTranslator({ locale: "en", messages: en }) as unknown as Translate;

const quote = (input: string, minimumOutput: string) => ({ inputMint: "in", outputMint: "out", input, quotedOutput: minimumOutput, minimumOutput });
const report = {
  experiment: "five-ai-v1",
  status: "observing",
  startedAt: "2026-11-24T23:01:51.812Z",
  endsAt: "2026-12-04T23:01:51.812Z",
  deployedCommit: "4f81eee0000000000000000000000000000000",
  lastPollAt: "2026-11-26T13:00:00.000Z",
  pollError: null,
  startingUsdcPerAccount: 10000,
  totalStartingUsdc: 20000,
  cadence: { reviewHours: 1, marketScreenHours: 4, durationHours: 240 },
  coverage: [{ epoch: 36, at: "2026-11-26T11:02:00.000Z", count: 403 }],
  assets: {
    nvidia: { ticker: "NVDA", name: "NVIDIA", logo: "https://example.com/nvda.png" },
    amd: { ticker: "AMD", name: "Advanced Micro Devices", logo: null },
  },
  accounts: [
    {
      accountId: "trader-1",
      startedAt: "2026-11-24T23:01:51.812Z",
      endsAt: "2026-12-04T23:01:51.812Z",
      nextCheckAt: "2026-11-26T14:01:51.812Z",
      status: "observing",
      book: { cash: "8999990000", positions: { nvidia: { mint: "NVDAx", quantity: "993010000" } } },
      lastError: null,
      netPnlUsdc: -1,
      returnPct: -0.01,
      observedDrawdownPct: 0.01,
      rounds: [
        {
          epoch: 29,
          at: "2026-11-26T04:02:00.000Z",
          method: "hourly-swing-v2",
          candidates: ["nvidia"],
          observations: [{ asset: "nvidia", source: "stock", session: "closed", marketClosed: true, signal: "hold" }],
          equityRaw: "10000000000",
        },
        {
          epoch: 30,
          at: "2026-11-26T05:02:00.000Z",
          method: "hourly-swing-v2",
          candidates: ["nvidia", "stock-ivnsacjc"],
          observations: [
            { asset: "nvidia", source: "stock", session: "closed", marketClosed: true, signal: "hold" },
            { asset: "stock-ivnsacjc", source: "token", error: "insufficient_recent_daily_bars", signal: "hold" },
          ],
          equityRaw: "10000000000",
        },
        {
          epoch: 31,
          at: "2026-11-26T15:02:00.000Z",
          method: "hourly-swing-v2",
          candidates: ["nvidia"],
          observations: [
            {
              asset: "nvidia",
              source: "stock",
              session: "regular",
              signal: "buy",
              filled: true,
              terms: quote("1000000000", "995000000"),
              mark: "999000000",
              research: { tools: ["inspectSignals", "inspectBars"], model: "gpt-test", selected: "breakout-v1", rationale: "Hourly close cleared the 20-bar high with the daily trend intact." },
            },
          ],
          equityRaw: "9999000000",
        },
      ],
    },
    {
      accountId: "trader-2",
      startedAt: "2026-11-24T23:01:51.812Z",
      endsAt: "2026-12-04T23:01:51.812Z",
      nextCheckAt: "2026-11-26T14:01:51.812Z",
      status: "observing",
      book: { cash: "9940000000", positions: {} },
      lastError: "market_round_unavailable",
      netPnlUsdc: -60,
      returnPct: -0.6,
      observedDrawdownPct: 0.6,
      rounds: [
        {
          epoch: 31,
          at: "2026-11-28T15:30:00.000Z",
          method: "hourly-swing-v2",
          candidates: [],
          observations: [
            { asset: "amd", source: "stock", session: "closed", marketClosed: true, signal: "sell", guardExit: "stop", filled: true, terms: quote("5000000", "950000000") },
          ],
          equityRaw: "9940000000",
        },
      ],
    },
  ],
} as unknown as PaperBenchmarkReport;

function renderView(props: Partial<PaperLabViewProps> = {}) {
  const { container } = renderWithProviders(
    <PaperLabView
      hideQuiet={false}
      limit={48}
      onHideQuietChange={() => {}}
      onRefresh={() => {}}
      onSelect={() => {}}
      onShowMore={() => {}}
      refreshing={false}
      report={report}
      selectedId={null}
      timeZone="Africa/Lagos"
      updatedAt={Date.parse("2026-11-26T13:05:00.000Z")}
      {...props}
    />,
  );
  return container;
}

const outcome = (obs: Partial<PaperLabObservation>) => observationOutcome({ asset: "a", ...obs }, t).label;

describe("paper lab", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("exists only in the PR 142 preview", () => {
    vi.stubEnv("NEXT_PUBLIC_DEPLOYMENT_ENV", "preview");
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_PR_NUMBER", "142");
    expect(paperLabEnabled()).toBe(true);
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_PR_NUMBER", "150");
    expect(paperLabEnabled()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_DEPLOYMENT_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_PR_NUMBER", "142");
    expect(paperLabEnabled()).toBe(false);
  });

  it("totals the latest marks and lists fills newest first", () => {
    expect(usdc("1234567")).toBe(1.234567);
    expect(usdc(null)).toBeNull();
    const total = combinedValue(report);
    expect(total.value).toBe(19939);
    expect(total.change).toBe(-61);
    expect(paperFills(report.accounts).map((f) => [f.accountId, f.side, f.usdc])).toEqual([
      ["trader-2", "sell", 950],
      ["trader-1", "buy", 1000],
    ]);
    const unpriced = { ...report, accounts: [{ ...report.accounts[0], rounds: [{ ...report.accounts[0].rounds[0], equityRaw: null }] }] };
    expect(combinedValue(unpriced).value).toBeNull();
    expect(combinedValue(unpriced).unknownAccounts).toBe(1);
  });

  it("names v2 accounts and counts the rules baseline apart from the AI agents", () => {
    const v2 = {
      ...report,
      experiment: "five-ai-v2",
      accounts: [
        { ...report.accounts[0], accountId: "v2-rules", policy: "rules" as const },
        { ...report.accounts[1], accountId: "v2-trader-2", policy: "ai" as const },
      ],
    };
    const text = renderView({ report: v2, selectedId: "v2-rules" }).textContent;
    expect(text).toContain("1 AI agent and 1 rules baseline trading test USDC");
    expect(text).toContain("Rules baseline journal");
    expect(text).toContain("Trader 2");
  });

  it("says the market switch is off on a switch-off round", () => {
    const off = { ...report, accounts: [{ ...report.accounts[0], rounds: [{ ...report.accounts[0].rounds[0], marketSwitch: "off" as const }] }] };
    expect(renderView({ report: off }).textContent).toContain("Market switch off");
  });

  it("gives each review outcome a plain label", () => {
    expect(outcome({ marketClosed: true })).toBe("US market closed");
    expect(outcome({ error: "insufficient_recent_hourly_bars" })).toBe("Missing recent hourly candles");
    expect(outcome({ filled: true, signal: "sell", guardExit: "stop" })).toBe("Sold · stop hit");
    expect(outcome({ research: { selected: "cash" } })).toBe("Chose cash");
    expect(outcome({ research: { selected: "cash", error: "rule_not_signalling" } })).toBe("Chose cash");
    expect(outcome({ research: { selected: "cash", error: "research_unavailable" } })).toBe("Research unavailable");
    expect(outcome({ research: { selected: "breakout-v1" } })).toBe("Chose breakout · held");
    expect(outcome({ error: "spread_too_wide" })).toBe("Spread too wide to enter");
    expect(outcome({ error: "some_new_code" })).toBe("some new code");
    expect(outcome({ shadow: true, filled: false, signal: "buy", research: { selected: "breakout-v1" } })).toBe("Would buy · switch off");
    expect(outcome({ shadow: true, filled: false, research: { selected: "cash" } })).toBe("Would skip · switch off");
    expect(isQuietRound(report.accounts[0].rounds[0])).toBe(true);
    expect(isQuietRound(report.accounts[0].rounds[1])).toBe(false);
  });

  it("explains a switch-off round from the recorded reading", () => {
    expect(
      switchOffReason(
        { indexClose: 650.99, indexAverage: 707.02, indexAverageDays: 50, breadthPct: 31, minBreadthPct: 50, on: false },
        "en-US",
        t,
      ),
    ).toBe(
      "Market switch off: QQQ closed at 650.99, below its 50-day average of 707.02; 31% of stocks are above their 20-day average, under the 50% needed. No new entries until QQQ closes above its 50-day average and at least 50% of stocks are above their 20-day average.",
    );
    expect(switchOffReason(undefined, "en-US", t)).toMatch(/^Market switch off: QQQ is below its 50-day average/);
  });

  it("shows balances, logos and the selected journal with the model's rationale", () => {
    const container = renderView();
    const text = container.textContent;
    expect(screen.getByRole("heading", { level: 1, name: "Paper traders" })).toBeInTheDocument();
    expect(text).toContain("19,939.00 USDC");
    expect(text).toContain("−61.00 USDC");
    expect(text).toContain("Trader 1");
    expect(text).toContain("Trader 2");
    expect(container.querySelector('img[src="https://example.com/nvda.png"]')).not.toBeNull();
    expect(text).toContain("Hourly close cleared the 20-bar high");
    expect(text).toContain("Spent 1,000.00 USDC");
    expect(text).toContain("US market closed");
    expect(text).toContain("Missing recent daily candles");
    expect(text).toContain("Stock data");
    expect(text).toContain("Token data");
    expect(text).toContain("1 buys · 1 sells");
    expect(text).toContain("Showing 3 of 3 reviews");
  });

  it("selects another agent and hides quiet reviews", () => {
    const second = renderView({ selectedId: "trader-2" }).textContent;
    expect(second).toContain("Trader 2 journal");
    expect(second).toContain("Sold · stop hit");
    expect(second).toContain("Sale quoted at 950.00 USDC");
    expect(renderView({ hideQuiet: true }).textContent).toContain("Showing 2 of 2 reviews (1 quiet reviews hidden)");
  });

  it("loads the report through the query and says when this preview has no benchmark", async () => {
    // The loading state's animated logo checks for reduced motion and whether it is on screen.
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} }));
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    requestPaperBenchmark.mockResolvedValueOnce(report);
    renderWithProviders(<PaperLab />);
    expect(await screen.findByRole("heading", { level: 1, name: "Paper traders" })).toBeInTheDocument();

    requestPaperBenchmark.mockRejectedValueOnce(new ApiError("Not Found", 404));
    renderWithProviders(<PaperLab />);
    await waitFor(() => expect(screen.getByText("No paper traders here")).toBeInTheDocument());
  });
});

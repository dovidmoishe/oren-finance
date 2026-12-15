// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StrategyTest } from "@/components/strategies/strategy-test";
import { decodeTestParams, parseStrategyTest, strategiesEnabled, type StrategyTestView } from "@/lib/strategies";
import { renderWithProviders } from "./support/render";

const getTest = vi.hoisted(() => vi.fn());
vi.mock("@/services/strategies-api", () => ({ getTest }));
vi.mock("@/components/auth/auth-context", () => ({
  useOrenAuth: () => ({ ready: true, authenticated: true, userId: "user-1", getAccessToken: () => Promise.resolve("token"), open: () => {} }),
}));

const source = { asset: "QQQ", source: "coingecko" as const, coingeckoId: "nasdaq-xstock", mint: null, sessionsBefore: 300 };
const play = (kind: "buy" | "hold", explanation: string) => ({ kind, asset: kind === "buy" ? "QQQ" : null, usd: null, shares: null, price: null, costUsd: null, reason: null, explanation });

const done: StrategyTestView = {
  id: "11111111-1111-4111-8111-111111111111",
  versionId: "22222222-2222-4222-8222-222222222222",
  status: "done",
  assets: ["QQQ"],
  params: { average_days: 20, check: "daily" },
  startingUsd: 10_000,
  windowStart: "2026-11-23",
  windowEnd: "2026-12-07",
  sources: [source],
  result: {
    window: { from: "2026-11-23", to: "2026-12-07", sessions: 2 },
    startingUsd: 10_000,
    assets: ["QQQ"],
    params: { average_days: 20, check: "daily" },
    limits: { version: 1, allowedAssets: ["QQQ"], maxPositionPct: 100, maxOrderUsd: 10_000, maxDrawdownPct: 25, maxDailyLossPct: null, maxCostPctPerYear: 1, maxRoundTripBps: 100 },
    roundTripBps: { QQQ: 75 },
    feeUsd: 0.01,
    sources: [source],
    indexSource: source,
    days: [
      { session: "2026-11-23", at: "2026-11-23T21:00:00.000Z", closes: { QQQ: 650 }, targets: { QQQ: 1 }, checks: [], plays: [play("buy", "Bought 15.3 QQQ for $10,000.")], equityUsd: 9923.14, cashUsd: 0, buyAndHoldUsd: 9923.14 },
      { session: "2026-11-24", at: "2026-11-24T21:00:00.000Z", closes: { QQQ: 640 }, targets: { QQQ: 1 }, checks: [], plays: [play("hold", "Held QQQ 100%.")], equityUsd: 9770.5, cashUsd: 0, buyAndHoldUsd: 9770.5 },
    ],
    endUsd: 9770.5,
    buyAndHoldEndUsd: 9770.5,
    costUsd: 38.2,
    fills: 1,
    skips: 0,
    warnings: ["CoinGecko has 50 sessions of QQQ before the test."],
  },
  endUsd: 9770.5,
  buyAndHoldEndUsd: 9770.5,
  summary: "This was a test on two weeks of past data, not a prediction.",
  summaryModel: "cencori/gpt-5-mini",
  error: null,
  createdAt: "2026-12-09T00:00:00.000Z",
  finishedAt: "2026-12-09T00:00:05.000Z",
};

/** The price evidence section, found by its heading. */
async function evidenceSection() {
  const section = (await screen.findByRole("heading", { name: "Where the prices came from" })).closest("section");
  if (!section) throw new Error("The price evidence heading is outside a section");
  return within(section);
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  getTest.mockReset();
  vi.unstubAllGlobals();
});

describe("strategy test page", () => {
  it("shows progress while the test runs", async () => {
    getTest.mockResolvedValue({ ...done, status: "running", result: null, summary: null, finishedAt: null });
    renderWithProviders(<StrategyTest testId={done.id} />);
    expect(await screen.findByText("Trying on past prices…")).toBeTruthy();
    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("shows the summary, the plays with their explanations, the price source and the paper start", async () => {
    getTest.mockResolvedValue(done);
    renderWithProviders(<StrategyTest testId={done.id} />);
    expect(await screen.findByText(done.summary!)).toBeTruthy();
    expect(screen.getByText("Written by gpt-5-mini from the recorded plays and numbers only")).toBeTruthy();
    expect(screen.getByText("A try on past prices. It is not a prediction.")).toBeTruthy();
    expect(screen.getByText("Bought 15.3 QQQ for $10,000.")).toBeTruthy();
    expect(screen.getByText("Held QQQ 100%.")).toBeTruthy();
    expect(screen.getByText("CoinGecko has 50 sessions of QQQ before the test.")).toBeTruthy();
    expect(screen.getByText("1 trade · none skipped · $38.20 in trading costs")).toBeTruthy();
    const start = screen.getByRole("link", { name: /Start an agent with these settings/ });
    expect(start.getAttribute("href")).toBe(
      `/app/agents/playbooks/${done.versionId}?params=${encodeURIComponent(JSON.stringify(done.result!.params))}&assets=QQQ&sourceTestId=${done.id}&priceMode=coingecko_token`,
    );
  });

  it("shows each asset's recorded prices with their source and the CoinGecko attribution", async () => {
    getTest.mockResolvedValue(done);
    renderWithProviders(<StrategyTest testId={done.id} />);
    const evidence = await evidenceSection();
    expect(evidence.getByRole("link", { name: "CoinGecko · nasdaq-xstock" }).getAttribute("href")).toBe("https://www.coingecko.com/en/coins/nasdaq-xstock");
    expect(evidence.getByText("2 closes in this window, $650.00 on Nov 23, 2026 to $640.00 on Nov 24, 2026")).toBeTruthy();
    expect(evidence.getByText("300 earlier sessions for warm-up")).toBeTruthy();
    expect(evidence.getByRole("link", { name: "Price data by CoinGecko" })).toBeTruthy();
    expect(screen.getByText("Closes read: QQQ $650.00")).toBeTruthy();
  });

  it("labels a Tokens feed asset, lists an untraded index and leaves out the attribution without CoinGecko", async () => {
    const amd = { fallback: true, asset: "AMD", source: "tokens" as const, coingeckoId: null, mint: "AMDmint1111", sessionsBefore: 0 };
    const index = { ...source, source: "tokens" as const, coingeckoId: null };
    const days = done.result!.days.map((d) => ({ ...d, closes: { AMD: 120 } }));
    getTest.mockResolvedValue({ ...done, result: { ...done.result!, assets: ["AMD"], sources: [amd], indexSource: index, days }, summaryModel: "template" });
    renderWithProviders(<StrategyTest testId={done.id} />);
    const evidence = await evidenceSection();
    expect(evidence.getByText("Tokens stock feed (not on CoinGecko)")).toBeInTheDocument();
    expect(evidence.getByText("Tokens stock feed")).toBeInTheDocument();
    expect(evidence.getByText("Solana token AMDmint1111")).toBeTruthy();
    expect(evidence.getByText("Market index, not traded")).toBeTruthy();
    expect(evidence.getByText("No closes recorded in this window")).toBeTruthy();
    expect(evidence.getByText("No earlier sessions for warm-up")).toBeTruthy();
    expect(evidence.queryByRole("link")).toBeNull();
    expect(screen.getByText("Built from the recorded plays and numbers")).toBeTruthy();
  });

  it("shows why a test failed", async () => {
    getTest.mockResolvedValue({ ...done, status: "failed", result: null, error: "Prices for NVDA are unavailable" });
    renderWithProviders(<StrategyTest testId={done.id} />);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Prices for NVDA are unavailable"));
  });
});

describe("strategy test parsing", () => {
  it("accepts a test and refuses malformed ones", () => {
    expect(parseStrategyTest(done)).toBe(done);
    expect(() => parseStrategyTest({ ...done, sources: [{ ...source, priceMode: "unknown" }] })).toThrow(/sources/);
    expect(() => parseStrategyTest({ ...done, result: { ...done.result, indexSource: null } })).toThrow(/sources/);
    expect(() => parseStrategyTest({ ...done, status: "paused" })).toThrow(/status/);
    expect(() => parseStrategyTest({ ...done, result: { days: "x" } })).toThrow(/result/);
  });

  it("decodes params carried in the query", () => {
    expect(decodeTestParams(JSON.stringify({ average_days: 20, check: "daily" }))).toEqual({ average_days: 20, check: "daily" });
    expect(decodeTestParams("{bad")).toBeNull();
    expect(decodeTestParams(JSON.stringify({ a: { nested: 1 } }))).toBeNull();
    expect(decodeTestParams(undefined)).toBeNull();
  });
});

describe("strategies flag", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("shows strategies only in the PR 236 preview unless the flag is on", () => {
    vi.stubEnv("NEXT_PUBLIC_STRATEGIES_ENABLED", "");
    vi.stubEnv("NEXT_PUBLIC_DEPLOYMENT_ENV", "preview");
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_PR_NUMBER", "236");
    expect(strategiesEnabled()).toBe(true);
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_PR_NUMBER", "142");
    expect(strategiesEnabled()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_DEPLOYMENT_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_PR_NUMBER", "236");
    expect(strategiesEnabled()).toBe(false);
  });
});

// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StrategyDetail } from "@/components/strategies/strategy-detail";
import type { VersionView } from "@/lib/strategies";
import { renderWithProviders } from "./support/render";

const api = vi.hoisted(() => ({ getVersion: vi.fn(), listStrategies: vi.fn(), listTests: vi.fn(), startTest: vi.fn(), startRun: vi.fn() }));
vi.mock("@/services/strategies-api", () => api);
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/auth/auth-context", () => ({
  useOrenAuth: () => ({ ready: true, authenticated: true, userId: "user-1", getAccessToken: () => Promise.resolve("token"), open: () => {} }),
}));

const VERSION_ID = "22222222-2222-4222-8222-222222222222";
const limits = { version: 1 as const, allowedAssets: ["QQQ", "SPY"], maxPositionPct: 100, maxOrderUsd: 10_000, maxDrawdownPct: 25, maxDailyLossPct: null, maxCostPctPerYear: 1, maxRoundTripBps: 100 };
const version: VersionView = {
  id: VERSION_ID,
  version: 1,
  status: "gated",
  source: "export default {}",
  paramsSchema: { average_days: { type: "integer", label: "Average days", default: 200, min: 50, max: 250 } },
  card: {
    name: "QQQ 200 Switch",
    summary: "Holds QQQ above its 200-day average.",
    changesFromThesis: [],
    assets: ["QQQ", "SPY"],
    params: [],
    checks: ["QQQ above its 200-day average"],
    behaviour: { worstDropPct: 30, buyAndHoldWorstDropPct: 50, investedPct: 70, changesPerYear: 2, costPctPerYear: 0.2 },
    warnings: [],
    gatesPassed: true,
  },
  defaultAssets: ["QQQ", "SPY"],
  defaultLimits: limits,
  history: {
    periods: [{ label: "Full", from: "2000-01-01", to: "2026-11-27", strategy: { cagrPct: 8, maxDrawdownPct: 30 }, buyAndHold: { cagrPct: 9, maxDrawdownPct: 50 } }],
    latest: { at: "2026-11-25T19:00:00.000Z", targets: { QQQ: 1 } },
  },
};

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  api.getVersion.mockResolvedValue(version);
  api.listStrategies.mockResolvedValue({
    strategies: [],
    limitLabels: {},
    maxCostBudgetPct: 3,
    testPeriods: {
      periods: [
        { id: "2w", unit: "week", count: 2, sessions: 10 },
        { id: "3m", unit: "month", count: 3, sessions: 63 },
        { id: "1y", unit: "year", count: 1, sessions: 252 },
      ],
      defaultPeriod: "2w",
      customSessions: { min: 5, max: 252 },
    },
  });
  api.listTests.mockResolvedValue([]);
  api.startRun.mockReset().mockResolvedValue({ id: "run-1" });
  api.startTest.mockReset();
  api.startTest.mockResolvedValue({ id: "test-1" });
});

afterEach(() => vi.unstubAllGlobals());

describe("StrategyDetail", () => {
  it("says the history uses the tested defaults, with no warning while they are selected", async () => {
    renderWithProviders(<StrategyDetail versionId={VERSION_ID} />);
    expect(await screen.findByText("The history and holdings below use the tested default settings on QQQ, SPY.")).toBeInTheDocument();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("warns when settings from a test differ from the tested defaults", async () => {
    renderWithProviders(<StrategyDetail versionId={VERSION_ID} initialParams={{ average_days: 100 }} />);
    expect(await screen.findByRole("note")).toHaveTextContent("You changed the settings or assets");
  });

  it("warns when a test's assets differ from the tested assets", async () => {
    renderWithProviders(<StrategyDetail versionId={VERSION_ID} initialAssets={["QQQ"]} />);
    expect(await screen.findByRole("note")).toBeInTheDocument();
  });

  it("warns once the user changes a setting", async () => {
    const user = userEvent.setup();
    renderWithProviders(<StrategyDetail versionId={VERSION_ID} />);
    const input = await screen.findByLabelText(/Average days/);
    await user.clear(input);
    await user.type(input, "120");
    expect(screen.getByRole("note")).toBeInTheDocument();
  });

  it("tests the last 2 weeks by default", async () => {
    const user = userEvent.setup();
    renderWithProviders(<StrategyDetail versionId={VERSION_ID} />);
    await user.click(await screen.findByRole("button", { name: "Try on history" }));
    expect(api.startTest).toHaveBeenLastCalledWith(expect.anything(), VERSION_ID, expect.objectContaining({ period: "2w" }));
  });

  it("uses the chosen token feed for the selected replay period", async () => {
    const user = userEvent.setup();
    renderWithProviders(<StrategyDetail versionId={VERSION_ID} />);
    await user.click(await screen.findByRole("radio", { name: /CoinGecko/ }));
    await user.click(screen.getByRole("button", { name: "3M" }));
    await user.click(screen.getByRole("button", { name: "Try on history" }));
    expect(api.startTest).toHaveBeenLastCalledWith(expect.anything(), VERSION_ID, expect.objectContaining({ period: "3m", priceMode: "coingecko_token" }));
  });

  it("keeps the saved replay and its token feed when starting a paper agent", async () => {
    const user = userEvent.setup();
    renderWithProviders(<StrategyDetail versionId={VERSION_ID} initialPriceMode="coingecko_token" sourceTestId="saved" />);
    expect(await screen.findByRole("radio", { name: /CoinGecko/ })).toBeChecked();
    await user.click(screen.getByRole("button", { name: /Start agent with/ }));
    expect(api.startRun).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ sourceTestId: "saved", priceMode: "coingecko_token" }));
  });

  it("tests custom dates, and refuses an end before the start", async () => {
    const user = userEvent.setup();
    renderWithProviders(<StrategyDetail versionId={VERSION_ID} />);
    await user.click(await screen.findByRole("button", { name: "Custom" }));
    const test = screen.getByRole("button", { name: "Try on history" });
    expect(test).toBeDisabled();
    const from = screen.getByLabelText("From");
    const to = screen.getByLabelText("To");
    await user.type(from, "2026-03-13");
    await user.type(to, "2026-03-02");
    expect(screen.getByText("Pick a start date and an end date after it")).toBeInTheDocument();
    expect(test).toBeDisabled();
    await user.clear(from);
    await user.type(from, "2026-01-05");
    await user.click(test);
    expect(api.startTest).toHaveBeenLastCalledWith(expect.anything(), VERSION_ID, expect.objectContaining({ from: "2026-01-05", to: "2026-03-02" }));
    expect(api.startTest.mock.lastCall?.[2]).not.toHaveProperty("period");
  });

  it("labels the periods the API serves, and only those", async () => {
    renderWithProviders(<StrategyDetail versionId={VERSION_ID} />);
    const group = await screen.findByRole("group", { name: "Test period" });
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(["2W", "3M", "1Y", "Custom"]);
  });

  it("tests the server's default window when the API serves no periods", async () => {
    const user = userEvent.setup();
    api.listStrategies.mockResolvedValue({ strategies: [], limitLabels: {}, maxCostBudgetPct: 3, testPeriods: null });
    renderWithProviders(<StrategyDetail versionId={VERSION_ID} />);
    await user.click(await screen.findByRole("button", { name: "Try on history" }));
    expect(screen.queryByRole("group", { name: "Test period" })).not.toBeInTheDocument();
    const body = api.startTest.mock.lastCall?.[2];
    expect(body).not.toHaveProperty("period");
    expect(body).not.toHaveProperty("from");
  });
});

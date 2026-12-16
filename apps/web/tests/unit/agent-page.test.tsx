// @vitest-environment jsdom
import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentPage } from "@/components/agents/agent-page";
import { queryKeys } from "@/lib/query/keys";
import type { RunView } from "@/lib/strategies";
import { useAgentStore } from "@/store";
import { renderWithProviders } from "./support/render";

const api = vi.hoisted(() => ({
  getRun: vi.fn(),
  listFindings: vi.fn(),
  renameRun: vi.fn(),
  getVersion: vi.fn(),
}));
vi.mock("@/services/strategies-api", () => api);
vi.mock("@/services/agent-service", () => ({ streamAgentMessage: vi.fn(), getAgentThreadMessages: vi.fn() }));
vi.mock("@/components/auth/auth-context", () => ({
  useOrenAuth: () => ({ ready: true, authenticated: true, userId: "user-1", address: "wallet-1", getAccessToken: () => Promise.resolve("token"), open: () => {} }),
}));

const RUN_ID = "11111111-1111-4111-8111-111111111111";
const limits = { version: 1 as const, allowedAssets: ["QQQ"], maxPositionPct: 100, maxOrderUsd: 10_000, maxDrawdownPct: 25, maxDailyLossPct: null, maxRoundTripBps: 100 };
const run: RunView = {
  id: RUN_ID,
  versionId: "22222222-2222-4222-8222-222222222222",
  name: "Momentum Max",
  strategyName: "QQQ 200 Switch",
  status: "running",
  holdReasons: [],
  assets: ["QQQ"],
  priceMode: "stock",
  priceSources: [],
  params: {},
  paramsSchema: {},
  limits,
  limitLines: ["Stops after a 25% fall from the peak"],
  book: { cashUsdcRaw: "0", positions: {}, peakUsd: 10_000, previousCloseUsd: null, lastMarkUsd: 10_000, lastMarkAt: null, startingUsd: 10_000 },
  nextAt: null,
  lastDecisionAt: null,
  endedAt: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  card: {
    name: "QQQ 200 Switch",
    summary: "Holds QQQ above its 200-day average.",
    changesFromThesis: [],
    assets: ["QQQ"],
    params: [],
    checks: [],
    behaviour: { worstDropPct: 30, buyAndHoldWorstDropPct: 50, investedPct: 70, changesPerYear: 2 },
    warnings: [],
    gatesPassed: true,
  },
  decision: null,
  events: [{ id: 1, at: "2026-12-10T21:00:00.000Z", type: "fill", explanation: "Bought QQQ: it closed above its 200-day average." }],
};

/** The page section under a heading. */
async function sectionOf(name: string) {
  const section = (await screen.findByRole("heading", { name })).closest("section");
  if (!section) throw new Error(`The ${name} heading is outside a section`);
  return section;
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  window.localStorage.clear();
  useAgentStore.setState({ panelOpen: false, agentTag: undefined, isSending: false });
  api.getRun.mockResolvedValue(run);
  api.getVersion.mockResolvedValue(new Promise(() => {}));
  api.listFindings.mockResolvedValue([]);
  api.renameRun.mockReset().mockResolvedValue({ name: "Steady Eddie" });
});

afterEach(() => vi.unstubAllGlobals());

describe("agent page", () => {
  it("drops a settings draft once a finding changes the run's settings", async () => {
    const withParam: RunView = {
      ...run,
      params: { average_days: 200 },
      paramsSchema: { average_days: { type: "integer", label: "Average days", default: 200, min: 50, max: 250 } },
    };
    api.getRun.mockResolvedValue(withParam);
    const { client } = renderWithProviders(<AgentPage runId={RUN_ID} />);
    const field = await screen.findByLabelText(/Average days/);
    fireEvent.change(field, { target: { value: "120" } });
    expect(field).toHaveValue(120);
    expect(screen.getByRole("button", { name: "Save settings" })).toBeEnabled();
    // A finding is applied (or the run changes elsewhere): the run reloads with a new value.
    api.getRun.mockResolvedValue({ ...withParam, params: { average_days: 80 } });
    await client.invalidateQueries({ queryKey: queryKeys.account.strategyRun("user-1", RUN_ID) });
    expect(await screen.findByDisplayValue("80")).toBe(field);
    expect(screen.getByRole("button", { name: "Save settings" })).toBeDisabled();
  });

  it("refuses a run view without the ids it links with", async () => {
    const { parseRunView } = await import("@/lib/agents");
    expect(parseRunView(run).versionId).toBe(run.versionId);
    expect(() => parseRunView({ ...run, versionId: undefined })).toThrow();
    expect(() => parseRunView({ ...run, paramsSchema: undefined })).toThrow();
    // Parsed, not cast: a field the API adds later is dropped rather than trusted.
    expect(parseRunView({ ...run, extra: 1 })).not.toHaveProperty("extra");
  });

  it("reads a run from an API without price modes as stock prices with nothing recorded", async () => {
    const { parseRunView } = await import("@/lib/agents");
    const older: Record<string, unknown> = { ...run };
    delete older.priceMode;
    delete older.priceSources;
    const parsed = parseRunView({ ...older, decision: { at: "2026-12-10T21:00:00.000Z", targets: { QQQ: 1 }, checks: [] } });
    expect([parsed.priceMode, parsed.priceSources, parsed.decision?.inputs]).toEqual(["stock", [], null]);
    expect(() => parseRunView({ ...run, priceMode: "guess" })).toThrow();
  });

  // Runs saved with the trading-cost budget still carry it in their limits, book and card.
  it("reads a run stored with the retired trading-cost budget and drops it", async () => {
    const { parseRunView } = await import("@/lib/agents");
    const parsed = parseRunView({
      ...run,
      limits: { ...limits, maxCostPctPerYear: 1 },
      book: { ...run.book, costs: [{ at: "2026-12-01T00:00:00.000Z", usd: 1.25 }] },
      card: { ...run.card, behaviour: { ...run.card.behaviour, costPctPerYear: 0.2 } },
    });
    expect(parsed.limits).toEqual(limits);
    expect(parsed.book).not.toHaveProperty("costs");
    expect(parsed.card.behaviour).not.toHaveProperty("costPctPerYear");
  });

  it("shows the prices the last decision read and where each series comes from, with CoinGecko's credit", async () => {
    const qqq = { asset: "QQQ", role: "asset" as const, source: "coingecko_token" as const, coingeckoId: "nasdaq-xstock", mint: "Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ" };
    api.getRun.mockResolvedValue({
      ...run,
      priceMode: "coingecko_token",
      events: [{
        id: 2, type: "decision", at: "2026-12-09T21:00:00.000Z", explanation: "Held QQQ.",
        inputs: { at: "2026-12-09T21:00:00.000Z", priceMode: "coingecko_token", prices: [{ ...qqq, sessions: 259, lastSession: "2026-12-09", lastClose: 609 }] },
      }],
      priceSources: [{ ...qqq, pinnedAt: "2026-12-01T00:00:00.000Z" }],
      decision: {
        at: "2026-12-10T21:00:00.000Z",
        targets: { QQQ: 1 },
        checks: [],
        inputs: { at: "2026-12-10T21:00:00.000Z", priceMode: "coingecko_token", prices: [{ ...qqq, sessions: 260, lastSession: "2026-12-10", lastClose: 612.4 }] },
      },
    });
    renderWithProviders(<AgentPage runId={RUN_ID} />);
    const now = within(await sectionOf("Now"));
    expect(screen.getByText("$609.00 at the close on Dec 9, 2026 · 259 sessions read")).toBeInTheDocument();
    expect(now.getByText("1 price series")).toBeInTheDocument();
    expect(now.getByRole("link", { name: "CoinGecko tokenized stock price · nasdaq-xstock" })).toHaveAttribute("href", "https://www.coingecko.com/en/coins/nasdaq-xstock");
    expect(now.getByText("$612.40 at the close on Dec 10, 2026 · 260 sessions read")).toBeInTheDocument();
    expect(now.getByRole("link", { name: "Price data by CoinGecko" })).toBeInTheDocument();
    const rules = within(await sectionOf("Rules"));
    expect(rules.getByText("CoinGecko prices of the tokenized stock")).toBeInTheDocument();
    expect(rules.getByText(`Solana token ${qqq.mint}`)).toBeInTheDocument();
    expect(rules.getByText("Fixed when the agent started, Dec 1, 2026")).toBeInTheDocument();
  });

  it("says when a decision kept no prices instead of showing any", async () => {
    api.getRun.mockResolvedValue({ ...run, decision: { at: "2026-12-10T21:00:00.000Z", targets: { QQQ: 1 }, checks: [], inputs: null } });
    renderWithProviders(<AgentPage runId={RUN_ID} />);
    const now = within(await sectionOf("Now"));
    expect(now.getAllByText("The prices behind this decision were not recorded.").length).toBeGreaterThan(0);
    expect(now.queryByRole("link", { name: "Price data by CoinGecko" })).not.toBeInTheDocument();
    expect(within(await sectionOf("Rules")).getByText("Stock market prices")).toBeInTheDocument();
  });

  it("renames the agent inline", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AgentPage runId={RUN_ID} />);
    await user.click(await screen.findByRole("button", { name: "Rename" }));
    const field = screen.getByRole("textbox", { name: "Agent name" });
    expect(field).toHaveValue("Momentum Max");
    await user.clear(field);
    await user.type(field, "  Steady   Eddie ");
    await user.click(screen.getByRole("button", { name: "Save name" }));
    expect(api.renameRun).toHaveBeenCalledWith(expect.any(Function), RUN_ID, "Steady Eddie");
  });

  it("refuses a name over 40 characters without calling the API", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AgentPage runId={RUN_ID} />);
    await user.click(await screen.findByRole("button", { name: "Rename" }));
    const field = screen.getByRole("textbox", { name: "Agent name" });
    await user.clear(field);
    await user.type(field, "x".repeat(41));
    await user.click(screen.getByRole("button", { name: "Save name" }));
    expect(screen.getByRole("alert")).toHaveTextContent("A name is at most 40 characters");
    expect(api.renameRun).not.toHaveBeenCalled();
  });

  it("shows the activity verbatim, keeps Needs you hidden with nothing open, and asks the agent", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AgentPage runId={RUN_ID} />);
    expect(await screen.findByText("Bought QQQ: it closed above its 200-day average.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Needs you" })).not.toBeInTheDocument();
    const rules = screen.getByRole("heading", { name: "Rules" }).closest("section")!;
    const rows = within(rules).getAllByRole("group");
    expect(rows.length).toBeGreaterThanOrEqual(3);
    for (const row of rows) expect(row).not.toHaveAttribute("open");
    expect(within(rules).getByRole("link", { name: /Follows the playbook QQQ 200 Switch/ })).toHaveAttribute("href", "/app/agents/playbooks/22222222-2222-4222-8222-222222222222");
    await user.click(screen.getByRole("button", { name: "Ask Momentum Max" }));
    expect(useAgentStore.getState().agentTag).toEqual({ id: RUN_ID, name: "Momentum Max" });
  });

  it("shows Needs you when a finding is open", async () => {
    api.listFindings.mockResolvedValue([
      { id: "f1", kind: "skips_repeat", status: "open", facts: {}, note: "3 buys were skipped.", noteModel: "template", proposal: null, openedAt: "2026-12-10T22:00:00.000Z" },
    ]);
    renderWithProviders(<AgentPage runId={RUN_ID} />);
    expect(await screen.findByRole("heading", { name: "Needs you" })).toBeInTheDocument();
    expect(screen.getByText("3 buys were skipped.")).toBeInTheDocument();
  });
});

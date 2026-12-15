// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentsHome } from "@/components/agents/agents-home";
import type { RunSummary } from "@/lib/agents";
import { useAgentStore } from "@/store";
import { renderWithProviders } from "./support/render";

const api = vi.hoisted(() => ({ listStrategies: vi.fn(), listRuns: vi.fn() }));
vi.mock("@/services/strategies-api", () => api);
const agentService = vi.hoisted(() => ({ streamAgentMessage: vi.fn(), getAgentThreadMessages: vi.fn() }));
vi.mock("@/services/agent-service", () => agentService);
vi.mock("@/components/auth/auth-context", () => ({
  useOrenAuth: () => ({ ready: true, authenticated: true, userId: "user-1", address: "wallet-1", getAccessToken: () => Promise.resolve("token"), open: () => {} }),
}));

const run = (over: Partial<RunSummary>): RunSummary => ({
  id: "11111111-1111-4111-8111-111111111111",
  versionId: "22222222-2222-4222-8222-222222222222",
  name: "Momentum Max",
  strategyName: "QQQ 200 Switch",
  openFindings: 0,
  latest: null,
  version: 1,
  mode: "paper",
  priceMode: "stock",
  assets: ["QQQ"],
  status: "running",
  holdReasons: [],
  valueUsd: 10_250,
  startingUsd: 10_000,
  lastDecisionAt: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  ...over,
});

const playbook = {
  id: "s1", slug: "qqq-200", name: "QQQ 200 Switch", summary: "Holds QQQ above its 200-day average.", authorKind: "oren", thesis: null,
  versionId: "22222222-2222-4222-8222-222222222222", version: 1, status: "gated", model: null, changes: [], costPctPerYear: 0.2, defaultAssets: ["QQQ"], createdAt: "2026-11-01T00:00:00.000Z",
};

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  window.localStorage.clear();
  useAgentStore.setState({ panelOpen: false, agentTag: undefined, messages: [], isSending: false });
  agentService.streamAgentMessage.mockReset().mockResolvedValue(undefined);
  api.listStrategies.mockResolvedValue({ strategies: [playbook], limitLabels: {}, maxCostBudgetPct: 3, testPeriods: null });
});

afterEach(() => vi.unstubAllGlobals());

describe("agents home", () => {
  it("shows each agent's latest explanation, its open findings and its paper value", async () => {
    api.listRuns.mockResolvedValue([
      run({ openFindings: 2, latest: { type: "fill", explanation: "Bought QQQ: it closed above its 200-day average.", at: "2026-12-10T21:00:00.000Z" } }),
      run({ id: "33333333-3333-4333-8333-333333333333", name: "Quiet One", status: "held", holdReasons: ["Paused by you"], valueUsd: null }),
    ]);
    renderWithProviders(<AgentsHome />);
    const first = (await screen.findByRole("link", { name: "Momentum Max" })).closest("li")!;
    expect(within(first).getByText("Bought QQQ: it closed above its 200-day average.")).toBeInTheDocument();
    expect(within(first).getByText("Needs you · 2")).toBeInTheDocument();
    expect(within(first).getByText("Paper money")).toBeInTheDocument();
    expect(within(first).getByText("+2.50% since start")).toBeInTheDocument();
    expect(first.querySelector("a")).toHaveAttribute("href", "/app/agents/11111111-1111-4111-8111-111111111111");

    const second = screen.getByRole("link", { name: "Quiet One" }).closest("li")!;
    expect(within(second).getByText("Paused by you")).toBeInTheDocument();
    expect(within(second).queryByText(/Needs you/)).not.toBeInTheDocument();
    // Unknown is not zero.
    expect(within(second).getAllByText("—")).toHaveLength(2);
  });

  it("says a new agent waits for its first check, and folds ended agents away", async () => {
    api.listRuns.mockResolvedValue([run({}), run({ id: "44444444-4444-4444-8444-444444444444", name: "Old Timer", status: "ended" })]);
    renderWithProviders(<AgentsHome />);
    const fresh = (await screen.findByRole("link", { name: "Momentum Max" })).closest("li")!;
    expect(within(fresh).getByText("Waiting for its first check")).toBeInTheDocument();
    const ended = screen.getByText("Old Timer").closest("details")!;
    expect(ended).not.toHaveAttribute("open");
    expect(within(ended).queryByRole("button", { name: "Ask Old Timer" })).not.toBeInTheDocument();
  });

  it("opens Oren with the agent tagged when the user taps Ask", async () => {
    const user = userEvent.setup();
    api.listRuns.mockResolvedValue([run({})]);
    renderWithProviders(<AgentsHome />);
    await user.click(await screen.findByRole("button", { name: "Ask Momentum Max" }));
    expect(useAgentStore.getState().panelOpen).toBe(true);
    expect(useAgentStore.getState().agentTag).toEqual({ id: "11111111-1111-4111-8111-111111111111", name: "Momentum Max" });
    expect(agentService.streamAgentMessage).not.toHaveBeenCalled();
  });

  it("sends a described agent to Oren, and shows the playbooks with no agents yet", async () => {
    const user = userEvent.setup();
    api.listRuns.mockResolvedValue([]);
    renderWithProviders(<AgentsHome />);
    expect(await screen.findByText("Your first agent starts with $10,000 of paper money.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /QQQ 200 Switch/ })).toHaveAttribute("href", "/app/agents/playbooks/22222222-2222-4222-8222-222222222222");
    await user.type(screen.getByLabelText("Describe a new agent"), "Buy the strongest of QQQ and TLT each month");
    await user.click(screen.getByRole("button", { name: "Ask Oren to build it" }));
    expect(useAgentStore.getState().panelOpen).toBe(true);
    const request = agentService.streamAgentMessage.mock.calls[0][0];
    expect(request.message).toBe("Build me an agent: Buy the strongest of QQQ and TLT each month");
    expect(request).not.toHaveProperty("agentId");
  });
});

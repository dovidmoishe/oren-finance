// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "./support/render";

const nav = vi.hoisted(() => ({ pathname: "/app/stocks/aapl" }));
const agent = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  sendMessage: vi.fn(),
}));

vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));
vi.mock("@/components/auth/wallet-context", () => ({ useWallet: () => ({ connected: true, publicKey: { toBase58: () => "wallet" } }) }));
vi.mock("@/components/auth/wallet-modal-context", () => ({ useWalletModal: () => ({ setVisible: () => {} }) }));
vi.mock("@/components/auth/auth-context", () => ({ useOrenAuth: () => ({ authenticated: true }) }));
vi.mock("@/components/brand/oren-logo", () => ({ OrenLogo: () => null }));
vi.mock("@/hooks/queries/portfolio", () => ({ usePortfolioQuery: () => ({}) }));
// The stock store still holds AAPL after navigating away: the panel must not trust it for NVDA.
vi.mock("@/hooks/queries/stock", () => ({ useViewedStock: () => ({ assetId: "aapl", ticker: "AAPL" }) }));
vi.mock("@/components/agent/agent-action-review", () => ({ AgentActionReview: () => null }));
vi.mock("@/store", () => ({
  useAgentStore: (select: (state: Record<string, unknown>) => unknown) => select(agent.state),
}));

const { AgentPanel } = await import("@/components/agent/agent-panel");

function setStore(expanded: boolean) {
  agent.state = {
    panelOpen: true, expanded, hydrated: true, messages: [], recentThreads: [], isLoadingHistory: false, isSending: false,
    initialize: async () => {}, setPanelOpen: () => {}, setExpanded: () => {}, newChat: () => {}, loadThread: async () => {},
    sendMessage: agent.sendMessage, stop: () => {}, retry: async () => {},
  };
}

const lastContext = () => agent.sendMessage.mock.calls.at(-1)?.[2];

beforeEach(() => {
  nav.pathname = "/app/stocks/aapl";
  agent.sendMessage.mockReset().mockResolvedValue(undefined);
  window.requestAnimationFrame = (callback) => { callback(0); return 0; };
  // jsdom has no layout, so element scrolling is a no-op here.
  Element.prototype.scrollTo = () => {};
});

describe("AgentPanel page context", () => {
  it("submits the current page with docked and expanded prompts across navigation", async () => {
    const user = userEvent.setup();
    setStore(false);
    const { rerender } = renderWithProviders(<AgentPanel />);
    await user.click(screen.getByRole("button", { name: "Research AAPL with sources" }));
    expect(lastContext()).toEqual({ page: "stock", assetId: "aapl" });

    nav.pathname = "/app/stocks/nvda";
    rerender(<AgentPanel />);
    expect(screen.queryByText(/AAPL/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Research this stock with sources" }));
    expect(lastContext()).toEqual({ page: "stock", assetId: "nvda" });
    expect(agent.sendMessage.mock.calls[0][2]).toEqual({ page: "stock", assetId: "aapl" });

    setStore(true);
    rerender(<AgentPanel />);
    await user.click(screen.getByRole("button", { name: "Analyze this stock for me" }));
    expect(lastContext()).toEqual({ page: "stock", assetId: "nvda" });

    nav.pathname = "/app/settings/connections";
    rerender(<AgentPanel />);
    await user.click(screen.getByRole("button", { name: "What can Oren help me with?" }));
    expect(lastContext()).toBeUndefined();
  });
});

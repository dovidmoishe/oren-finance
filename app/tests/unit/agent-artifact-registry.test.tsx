import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AgentArtifacts } from "@/components/agent/agent-artifacts";
import type { AgentArtifact } from "@/types";
import { renderWithProviders } from "./support/render";

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

const handlers = () => ({ onReviewQuote: vi.fn(), onReviewBasket: vi.fn(), onReviewLimitOrder: vi.fn() });
// Artifacts come from the agent's tool calls; only the fields a card reads matter here.
const artifact = (value: unknown) => value as AgentArtifact;

describe("artifact card registry", () => {
  it.each(["prepared_swap", "prepared_basket", "prepared_lock", "prepared_unlock"])("shows the wallet review card for %s", (type) => {
    renderWithProviders(<AgentArtifacts artifacts={[artifact({ type, data: {} })]} {...handlers()} />);
    expect(screen.getByText("Prepared action")).toBeInTheDocument();
    expect(screen.getByText("Wallet review required")).toBeInTheDocument();
  });

  it("hands a limit order proposal to review", async () => {
    const user = userEvent.setup();
    const props = handlers();
    const proposal = { side: "sell", ticker: "NVDA", limitPriceUsd: 200, amountUsd: 50, takingAmount: 0.25, outputSymbol: "USDC" };
    renderWithProviders(<AgentArtifacts artifacts={[artifact({ type: "limit_order", data: proposal })]} {...props} />);
    expect(screen.getByText("Sell limit")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Review limit order" }));
    expect(props.onReviewLimitOrder).toHaveBeenCalledWith(proposal);
  });

  it("reviews a copy-portfolio proposal as its basket", async () => {
    const user = userEvent.setup();
    const props = handlers();
    const basket = { id: "basket-1", allocations: [] };
    const proposal = { source: { displayName: "Ada" }, amountUsd: 100, allocations: [{ assetId: "nvda", ticker: "NVDA", weightPercent: 100 }], riskCopy: "Copies today's mix.", basket };
    renderWithProviders(<AgentArtifacts artifacts={[artifact({ type: "copy_portfolio_proposal", data: proposal })]} {...props} />);
    await user.click(screen.getByRole("button", { name: "Review copy basket" }));
    expect(props.onReviewBasket).toHaveBeenCalledWith(basket);
  });

  it("labels each chip from its own registry entry", () => {
    const artifacts = [
      artifact({ type: "prepared_lock", data: {} }),
      artifact({ type: "vaults", data: { positions: [], totalLockedValueUsd: 0 } }),
      artifact({ type: "limit_order", data: { side: "buy", ticker: "TSLA" } }),
      artifact({ type: "bitget_market", data: { symbol: "RAAPLUSDT", ticker: "AAPL" } }),
    ];
    renderWithProviders(<AgentArtifacts artifacts={artifacts} density="chips" {...handlers()} />);
    expect(screen.getByText("Prepared action")).toBeInTheDocument();
    expect(screen.getByText("Vault positions")).toBeInTheDocument();
    expect(screen.getByText("Buy TSLA limit")).toBeInTheDocument();
    expect(screen.getByText(/rAAPL\/USDT/)).toBeInTheDocument();
  });
});

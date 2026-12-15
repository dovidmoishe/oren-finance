// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AgentArtifacts } from "@/components/agent/agent-artifacts";
import type { AgentArtifact } from "@/types";
import { renderWithProviders } from "./support/render";

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

const handlers = { onReviewQuote: vi.fn(), onReviewBasket: vi.fn(), onReviewLimitOrder: vi.fn() };

// Artifacts come from the agent's tool calls; only the fields a card reads matter here.
function artifact(value: unknown) {
  return value as AgentArtifact;
}

const research = artifact({
  type: "research",
  data: {
    assetId: "aapl",
    ticker: "AAPL",
    name: "Apple",
    analysis: { data: null },
    opinions: { data: null },
    portfolio: { data: { allocationPercent: 12.5 } },
  },
});

const stock = artifact({ type: "stock", data: { assetId: "aapl", ticker: "AAPL", name: "Apple" } });

describe("AgentArtifacts", () => {
  it("writes research cards through the catalog", () => {
    renderWithProviders(<AgentArtifacts artifacts={[research]} {...handlers} />);
    expect(screen.getByText("Stock research")).toBeInTheDocument();
    expect(screen.getByText("Analysis is unavailable.")).toBeInTheDocument();
    expect(screen.getByText(/Writer views unavailable · 12\.5% of your portfolio/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open research view" })).toHaveAttribute("href", "/app/stocks/aapl");
  });

  it("shows a stock with no price as a dash and no daily change", () => {
    renderWithProviders(<AgentArtifacts artifacts={[stock]} {...handlers} />);
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText("No daily change")).toBeInTheDocument();
  });

  it("labels chips in the active language with counts", () => {
    const opportunities = artifact({ type: "opportunities", data: [{ assetId: "a", ticker: "A" }] });
    const orders = artifact({ type: "limit_orders", data: [] });
    renderWithProviders(<AgentArtifacts artifacts={[research, opportunities, orders]} density="chips" {...handlers} />);
    expect(screen.getByText("AAPL research")).toBeInTheDocument();
    expect(screen.getByText("1 opportunity")).toBeInTheDocument();
    expect(screen.getByText("0 limit orders")).toBeInTheDocument();
  });
});

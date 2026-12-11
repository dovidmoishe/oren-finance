// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { AgentComposerView } from "@/components/agent/agent-composer-view";
import { AgentMessage } from "@/components/agent/agent-conversation";
import { AgentWorkspace } from "@/components/agent/agent-workspace";
import { BasketProposal } from "@/components/trading/basket-proposal";
import type { AgentArtifact, AgentDisplayMessage, BasketResponse } from "@/types";
import { renderWithProviders } from "./support/render";

vi.mock("@/components/auth/auth-context", () => ({ useOrenAuth: () => ({ authenticated: true }) }));
vi.mock("@/components/brand/oren-logo", () => ({ OrenLogo: () => null }));
vi.mock("@/components/stock/stock-logo", () => ({ StockLogo: () => null }));

const handlers = { onReviewQuote: vi.fn(), onReviewBasket: vi.fn(), onReviewLimitOrder: vi.fn() };
// Only the ticker is read before a card would render; cards are paused, so nothing reads more.
const artifacts = [{ type: "analysis", data: { ticker: "SPCX" } }] as unknown as AgentArtifact[];
const base: AgentDisplayMessage = { id: "assistant-1", role: "assistant", content: "", createdAt: "", artifacts };

describe("agent messages while artifact cards are paused", () => {
  it("keeps tool results hidden before and during text streaming", () => {
    const { rerender } = renderWithProviders(<AgentMessage message={{ ...base, streaming: true }} {...handlers} />);
    expect(screen.getByRole("status")).toHaveTextContent("Oren is thinking");
    expect(screen.queryByText("SPCX")).not.toBeInTheDocument();

    rerender(<AgentMessage message={{ ...base, content: "SPCX is range-bound", streaming: true }} {...handlers} />);
    expect(screen.getByText("SPCX is range-bound")).toBeInTheDocument();
    expect(screen.queryByText("Analysis")).not.toBeInTheDocument();
  });

  it.each([false, undefined])("shows completed and restored answers without cards (streaming: %s)", (streaming) => {
    renderWithProviders(<AgentMessage message={{ ...base, content: "SPCX is range-bound.", streaming }} {...handlers} />);
    expect(screen.getByText("SPCX is range-bound.")).toBeInTheDocument();
    expect(screen.queryByText("Analysis")).not.toBeInTheDocument();
  });

  it("does not reveal buffered cards when a response stops", () => {
    renderWithProviders(<AgentMessage message={{ ...base, content: "Partial answer", interrupted: true }} {...handlers} />);
    expect(screen.getByText("Stopped before completion")).toBeInTheDocument();
    expect(screen.queryByText("Analysis")).not.toBeInTheDocument();
  });

  it.each([[[]], [[{ ...base, content: "Previous answer" }]]])("expanded chat keeps conversation and composer without a working-set rail", (messages) => {
    const { container } = renderWithProviders(
      <AgentWorkspace
        composer=""
        composerRef={{ current: null }}
        connected
        isLoadingHistory={false}
        isSending={false}
        messages={messages}
        onComposerChange={() => {}}
        onConnect={() => {}}
        onPrompt={() => {}}
        onRetry={() => {}}
        onStop={() => {}}
        onSubmit={() => {}}
        prompts={["Review my portfolio"]}
        scrollRef={{ current: null }}
        shouldFollowRef={{ current: true }}
        {...handlers}
      />,
    );
    expect(screen.getByRole("textbox", { name: "Ask Oren" })).toBeInTheDocument();
    expect(messages.length ? screen.getByText("Previous answer") : screen.getByText("What should we look at?")).toBeInTheDocument();
    expect(container.querySelector("aside")).toBeNull();
    expect(screen.queryByText(/Working set|Page context/)).not.toBeInTheDocument();
  });
});

describe("shared agent composer", () => {
  function Composer({ onSubmit, connected = true, isSending = false, initial = "" }: { onSubmit: () => void; connected?: boolean; isSending?: boolean; initial?: string }) {
    const [value, setValue] = useState(initial);
    return (
      <AgentComposerView
        composer={value}
        composerRef={{ current: null }}
        connected={connected}
        isSending={isSending}
        onComposerChange={setValue}
        onStop={() => {}}
        onSubmit={onSubmit}
        placeholder="Ask Oren"
      />
    );
  }

  it("disables sending an empty message and typing while disconnected", () => {
    const { rerender } = renderWithProviders(<Composer onSubmit={() => {}} />);
    expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();
    rerender(<Composer connected={false} initial="Hello" onSubmit={() => {}} />);
    expect(screen.getByRole("textbox")).toBeDisabled();
  });

  it("offers Stop while a response is sending", () => {
    renderWithProviders(<Composer isSending onSubmit={() => {}} />);
    expect(screen.getByRole("button", { name: "Stop response" })).toBeInTheDocument();
  });

  it("sends on Enter and adds a new line on Shift+Enter", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    renderWithProviders(<Composer onSubmit={onSubmit} />);
    await user.type(screen.getByRole("textbox"), "Add Tesla{Shift>}{Enter}{/Shift}");
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox")).toHaveValue("Add Tesla\n");
    await user.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe("shared basket proposal", () => {
  it("shows the total and hands the original proposal to review", async () => {
    const user = userEvent.setup();
    const basket = { id: "test", totalAmountUsd: 100.01, allocations: [{ assetId: "nvda", ticker: "NVDA", amountUsd: 100.01, weightPercent: 100 }] } as BasketResponse;
    const onReview = vi.fn();
    renderWithProviders(<BasketProposal basket={basket} onReview={onReview} />);
    expect(screen.getAllByText("$100.01").length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: /Review mix/ }));
    expect(onReview).toHaveBeenCalledWith(basket);
  });
});

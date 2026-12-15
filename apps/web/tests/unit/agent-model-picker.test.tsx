// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentComposerView, type AgentModelPickerProps } from "@/components/agent/agent-composer-view";
import { useAgentModelPicker } from "@/hooks/use-agent-model-picker";
import { useAgentStore } from "@/store/agent-store";
import type { AgentModelsResponse } from "@/types";
import { renderWithProviders } from "./support/render";

const getAgentModels = vi.fn();
const saveAgentModel = vi.fn();
vi.mock("@/services/agent-service", () => ({
  getAgentModels: (...args: unknown[]) => getAgentModels(...args),
  saveAgentModel: (...args: unknown[]) => saveAgentModel(...args),
  getAgentThreadMessages: vi.fn(),
  streamAgentMessage: vi.fn(),
}));

const models: AgentModelPickerProps["models"] = [
  { id: "fast", label: "Fast", provider: "openai", providerName: "OpenAI", weight: 1, canAuthor: false },
  { id: "gpt-5.5", label: "GPT-5.5", provider: "openai", providerName: "OpenAI", weight: 6, canAuthor: true },
  { id: "claude-sonnet", label: "Claude Sonnet", provider: "anthropic", providerName: "Anthropic", weight: 3, canAuthor: false },
  { id: "claude-opus", label: "Claude Opus", provider: "anthropic", providerName: "Anthropic", weight: 6, canAuthor: true },
];

beforeAll(() => {
  HTMLElement.prototype.hidePopover ??= function hidePopover() {};
});

function Composer({ modelPicker }: { modelPicker?: AgentModelPickerProps }) {
  return (
    <AgentComposerView
      composer=""
      composerRef={{ current: null }}
      connected
      isSending={false}
      modelPicker={modelPicker}
      onComposerChange={() => {}}
      onStop={() => {}}
      onSubmit={() => {}}
      placeholder="Ask Oren"
    />
  );
}

describe("composer model picker", () => {
  it("is hidden when only one model is offered", () => {
    renderWithProviders(<Composer modelPicker={{ models: models.slice(0, 1), selected: "fast", onSelect: () => {} }} />);
    expect(screen.queryByRole("button", { name: /Chat model/ })).not.toBeInTheDocument();
    expect(screen.getByText("Oren proposes. Your wallet approves.")).toBeInTheDocument();
  });

  it("shows the four models, their allowance weight and the selected one", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    renderWithProviders(
      <Composer modelPicker={{ models, selected: "claude-sonnet", onSelect, allowance: { remaining: 180, limit: 200 } }} />,
    );
    expect(screen.getByRole("button", { name: "Chat model: Claude Sonnet" })).toBeInTheDocument();
    for (const name of ["Fast", "GPT-5.5", "Claude Opus"])
      expect(screen.getByRole("button", { name: new RegExp(`^${name}`), hidden: true })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: /^Claude Sonnet/, hidden: true })).toHaveAttribute("aria-pressed", "true");
    const anthropic = within(screen.getByRole("group", { name: "Anthropic", hidden: true }));
    expect(anthropic.getByText("Writes strategy code").closest("button")).toHaveTextContent("Claude Opus");
    expect(anthropic.queryByText("GPT-5.5")).not.toBeInTheDocument();
    expect(screen.getByText("Uses 3× allowance")).toBeInTheDocument();
    expect(screen.getAllByText("Uses 6× allowance")).toHaveLength(2);
    expect(screen.getByText("180 of 200 left today")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Claude Opus/, hidden: true }));
    expect(onSelect).toHaveBeenCalledWith("claude-opus");
  });

  it("lets a touch user swipe through the list, and selects only on a tap", () => {
    const onSelect = vi.fn();
    renderWithProviders(<Composer modelPicker={{ models, selected: "fast", onSelect }} />);
    const opus = screen.getByRole("button", { name: /^Claude Opus/, hidden: true });
    const touch = (x: number, y: number) => ({ pointerType: "touch", clientX: x, clientY: y });

    // A swipe that starts on a row scrolls; it must not pick that row.
    fireEvent.pointerDown(opus, touch(20, 200));
    fireEvent.pointerUp(opus, touch(20, 140));
    fireEvent.pointerDown(opus, touch(20, 200));
    fireEvent.pointerCancel(opus);
    fireEvent.pointerUp(opus, touch(20, 200));
    expect(onSelect).not.toHaveBeenCalled();

    fireEvent.pointerDown(opus, touch(20, 200));
    fireEvent.pointerUp(opus, touch(22, 203));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("claude-opus");
  });

  it("opens from the keyboard as a native popover of native buttons", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Composer modelPicker={{ models, selected: "fast", onSelect: () => {} }} />);
    await user.tab();
    await user.tab();
    const trigger = screen.getByRole("button", { name: "Chat model: Fast" });
    expect(trigger).toHaveFocus();
    const menu = document.getElementById(trigger.getAttribute("popovertarget") ?? "");
    expect(menu).toHaveAttribute("popover", "auto");
    expect(menu?.querySelectorAll("button[type=button]")).toHaveLength(4);
  });
});

describe("useAgentModelPicker", () => {
  const response: AgentModelsResponse = {
    models,
    selected: "fast",
    defaultModel: "fast",
    allowance: { limit: 200, used: 12, remaining: 188, resetsAt: null },
  };

  function Harness() {
    const picker = useAgentModelPicker();
    return <Composer modelPicker={picker} />;
  }

  beforeEach(() => {
    getAgentModels.mockReset();
    saveAgentModel.mockReset();
    useAgentStore.setState({ walletAddress: "wallet-1", model: undefined });
  });

  it("starts on the saved choice, then saves and sends a picked model", async () => {
    const user = userEvent.setup();
    getAgentModels.mockResolvedValue(response);
    saveAgentModel.mockResolvedValue({ ...response, selected: "claude-opus", allowance: null });
    renderWithProviders(<Harness />);

    expect(await screen.findByRole("button", { name: "Chat model: Fast" })).toBeInTheDocument();
    expect(getAgentModels).toHaveBeenCalledWith("wallet-1", expect.anything());
    await user.click(screen.getByRole("button", { name: /^Claude Opus/, hidden: true }));

    expect(useAgentStore.getState().model).toBe("claude-opus");
    await waitFor(() => expect(saveAgentModel).toHaveBeenCalledWith("claude-opus", expect.anything()));
    expect(await screen.findByRole("button", { name: "Chat model: Claude Opus" })).toBeInTheDocument();
    // The allowance already loaded survives a save reply without one.
    expect(screen.getByText("188 of 200 left today")).toBeInTheDocument();
  });

  it("drops a picked model the server no longer offers", async () => {
    useAgentStore.setState({ model: "claude-opus" });
    getAgentModels.mockResolvedValue({ ...response, models: models.slice(0, 2) });
    renderWithProviders(<Harness />);
    await waitFor(() => expect(useAgentStore.getState().model).toBeUndefined());
    expect(screen.getByRole("button", { name: "Chat model: Fast" })).toBeInTheDocument();
  });
});

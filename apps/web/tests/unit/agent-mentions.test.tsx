// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentComposer, AgentMessage } from "@/components/agent/agent-conversation";
import { matchAgents, mentionQuery, withoutMention } from "@/hooks/use-agent-mention";
import { parseAgentTag, type RunSummary } from "@/lib/agents";
import { useAgentStore } from "@/store";
import { renderWithProviders } from "./support/render";

const api = vi.hoisted(() => ({ getStrategyAccess: vi.fn(), listRuns: vi.fn() }));
vi.mock("@/services/strategies-api", () => api);
const agentService = vi.hoisted(() => ({ streamAgentMessage: vi.fn(), getAgentThreadMessages: vi.fn() }));
vi.mock("@/services/agent-service", () => agentService);
vi.mock("@/hooks/use-agent-model-picker", () => ({ useAgentModelPicker: () => undefined }));
vi.mock("@/components/brand/oren-logo", () => ({ OrenLogo: () => null }));
vi.mock("@/components/auth/auth-context", () => ({
  useOrenAuth: () => ({ ready: true, authenticated: true, userId: "user-1", address: "wallet-1", getAccessToken: () => Promise.resolve("token"), open: () => {} }),
}));

const summary = (id: string, name: string, status: RunSummary["status"] = "running"): RunSummary => ({
  id, versionId: "v", name, strategyName: "QQQ 200 Switch", openFindings: 0, latest: null, version: 1, mode: "paper", priceMode: "stock", assets: ["QQQ"],
  status, holdReasons: [], valueUsd: null, startingUsd: null, lastDecisionAt: null, createdAt: "2026-12-01T00:00:00.000Z",
});

/** The composer as the panel uses it: its text in state, sending through the store. */
function Composer() {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  return (
    <AgentComposer
      composer={text}
      composerRef={ref}
      connected
      isSending={false}
      onComposerChange={setText}
      onStop={() => {}}
      onSubmit={() => {
        void useAgentStore.getState().sendMessage(text, "wallet-1");
        setText("");
      }}
    />
  );
}

beforeEach(() => {
  window.localStorage.clear();
  useAgentStore.setState({ agentTag: undefined, messages: [], isSending: false, threadId: undefined });
  agentService.streamAgentMessage.mockReset().mockResolvedValue(undefined);
  api.getStrategyAccess.mockResolvedValue({ enabled: true });
  api.listRuns.mockResolvedValue([summary("run-1", "Momentum Max"), summary("run-2", "Quiet One"), summary("run-3", "Old Timer", "ended")]);
});

afterEach(() => vi.unstubAllGlobals());

describe("tagging an agent in the composer", () => {
  it("picks an agent after @ and sends its id with the message", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Composer />);
    const box = screen.getByRole("textbox", { name: "Ask Oren" });
    await screen.findByRole("button", { name: "Tag an agent" });
    await user.type(box, "@mo");
    const options = await screen.findAllByRole("option");
    expect(options).toHaveLength(1);
    await user.click(screen.getByRole("option", { name: "Momentum Max" }));
    expect(screen.getByText("@Momentum Max")).toBeInTheDocument();
    expect(box).toHaveValue("");
    await user.type(box, "Why did you sell?{Enter}");
    const request = agentService.streamAgentMessage.mock.calls[0][0];
    expect(request).toMatchObject({ message: "Why did you sell?", agentId: "run-1" });
    expect(useAgentStore.getState().messages[0]).toMatchObject({ role: "user", agent: { id: "run-1", name: "Momentum Max" } });
  });

  it("lists only running and paused agents, picks with the keyboard, and removes the chip", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Composer />);
    await screen.findByRole("button", { name: "Tag an agent" });
    await user.click(screen.getByRole("button", { name: "Tag an agent" }));
    expect(await screen.findAllByRole("option")).toHaveLength(2);
    expect(screen.getByRole("option", { name: "Momentum Max" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("option", { name: "Quiet One" })).toBeInTheDocument();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(useAgentStore.getState().agentTag).toEqual({ id: "run-2", name: "Quiet One" });
    await user.click(screen.getByRole("button", { name: "Remove @Quiet One" }));
    expect(useAgentStore.getState().agentTag).toBeUndefined();
    await user.type(screen.getByRole("textbox", { name: "Ask Oren" }), "Hello{Enter}");
    expect(agentService.streamAgentMessage.mock.calls[0][0]).not.toHaveProperty("agentId");
  });

  it("offers no tagging without strategy access", async () => {
    api.getStrategyAccess.mockResolvedValue({ enabled: false });
    const user = userEvent.setup();
    renderWithProviders(<Composer />);
    await user.type(screen.getByRole("textbox", { name: "Ask Oren" }), "@mo");
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Tag an agent" })).not.toBeInTheDocument();
  });

  it("finds the mention being typed and drops it once picked", () => {
    expect(mentionQuery("hey @Mo")).toBe("Mo");
    expect(mentionQuery("email a@b")).toBeNull();
    expect(withoutMention("hey @Mo")).toBe("hey ");
    expect(matchAgents([{ id: "1", name: "Momentum Max" }, { id: "2", name: "Quiet" }], "max")).toEqual([{ id: "1", name: "Momentum Max" }]);
  });
});

describe("follow-ups while an agent is tagged", () => {
  it("sends prompt chips and card follow-ups to the tagged agent, and new chats to Oren", async () => {
    const store = useAgentStore.getState();
    store.setAgentTag({ id: "run-1", name: "Momentum Max" });
    // Prompt chips and the draft card's "Change something" call sendMessage without an agent.
    await store.sendMessage("I'd like to change something in the playbook", "wallet-1");
    expect(agentService.streamAgentMessage.mock.calls[0][0].agentId).toBe("run-1");
    // The stream mock never finishes the turn; end it as a completed reply would.
    useAgentStore.setState({ isSending: false });
    // News and calendar asks start a new chat first, which clears the tag.
    useAgentStore.getState().newChat("wallet-1");
    await useAgentStore.getState().sendMessage("What moved today?", "wallet-1");
    expect(agentService.streamAgentMessage.mock.calls[1][0]).not.toHaveProperty("agentId");
  });
});

describe("tagged messages in the conversation", () => {
  const handlers = { onReviewQuote: vi.fn(), onReviewBasket: vi.fn(), onReviewLimitOrder: vi.fn() };

  it("shows a tagged reply under the agent's name instead of Oren's", () => {
    renderWithProviders(
      <AgentMessage message={{ id: "a1", role: "assistant", content: "I sold QQQ at the close.", createdAt: "", agent: { id: "run-1", name: "Momentum Max" } }} {...handlers} />,
    );
    const reply = screen.getByRole("article", { name: "Reply from Momentum Max" });
    expect(reply).toHaveTextContent("Momentum Max");
    expect(reply).toHaveTextContent("agent");
    expect(reply).toHaveTextContent("I sold QQQ at the close.");
  });

  it("marks the agent a user message was sent to", () => {
    renderWithProviders(<AgentMessage message={{ id: "u1", role: "user", content: "Why?", createdAt: "", agent: { id: "run-1", name: "Momentum Max" } }} {...handlers} />);
    expect(screen.getByText("@Momentum Max")).toBeInTheDocument();
  });

  it("shows an untagged reply as Oren's and ignores a malformed tag", () => {
    renderWithProviders(<AgentMessage message={{ id: "a2", role: "assistant", content: "Hi", createdAt: "" }} {...handlers} />);
    expect(screen.queryByText("agent")).not.toBeInTheDocument();
    expect(parseAgentTag({ id: "run-1" })).toBeUndefined();
    expect(parseAgentTag(undefined)).toBeUndefined();
    expect(parseAgentTag({ id: "run-1", name: "Momentum Max", extra: 1 })).toEqual({ id: "run-1", name: "Momentum Max" });
  });
});

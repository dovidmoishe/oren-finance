// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const agent = vi.hoisted(() => ({ getAgentThreadMessages: vi.fn(), streamAgentMessage: vi.fn() }));
vi.mock("@/services/agent-service", () => agent);

let ApiError: typeof import("@/services/api-client").ApiError;
const RECENTS_KEY = "oren-agent-recents-v1";

/** A fresh store per test: the agent store is a module singleton. */
async function loadStore() {
  vi.resetModules();
  const { useAgentStore } = await import("@/store/agent-store");
  // The store checks `instanceof ApiError`, so errors must come from the same fresh module.
  ({ ApiError } = await import("@/services/api-client"));
  return useAgentStore;
}

function seedRecent(wallet: string, threadId: string) {
  window.localStorage.setItem(RECENTS_KEY, JSON.stringify({
    [wallet]: [{ id: threadId, title: "NVDA", updatedAt: "2026-11-08T00:00:00.000Z" }],
  }));
}

const savedIds = (wallet: string) =>
  (JSON.parse(window.localStorage.getItem(RECENTS_KEY) ?? "{}")[wallet] ?? []).map((item: { id: string }) => item.id);

beforeEach(() => {
  window.localStorage.clear();
  agent.getAgentThreadMessages.mockReset();
  agent.streamAgentMessage.mockReset().mockResolvedValue(undefined);
});

describe("agent thread restore", () => {
  it("does not restore the previous chat over a prompt sent before the panel initializes", async () => {
    const store = await loadStore();
    agent.getAgentThreadMessages.mockResolvedValue({ messages: [] });
    seedRecent("wallet", "previous");
    store.getState().newChat("wallet");
    await store.getState().sendMessage("Explain this article", "wallet", { page: "explore" });
    await store.getState().initialize("wallet");
    expect(agent.getAgentThreadMessages).not.toHaveBeenCalled();
    expect(agent.streamAgentMessage.mock.calls[0][0].threadId).toBeUndefined();
    expect(store.getState().messages[0].content).toBe("Explain this article");
    expect(store.getState().recentThreads[0].id).toBe("previous");
  });

  it("starts a fresh conversation without the previous thread and ignores its late history", async () => {
    const store = await loadStore();
    let restore!: (value: unknown) => void;
    agent.getAgentThreadMessages.mockReturnValue(new Promise((resolve) => { restore = resolve; }));
    await store.getState().initialize("wallet");
    store.setState({ threadId: "old-thread", messages: [{ id: "old", role: "user", content: "Previous conversation", createdAt: "" }] });
    const history = store.getState().loadThread("old-thread");
    store.getState().newChat();
    await store.getState().sendMessage("Explain this article", "wallet", { page: "explore" });
    expect(agent.streamAgentMessage.mock.calls[0][0].threadId).toBeUndefined();
    expect(store.getState().isLoadingHistory).toBe(false);
    restore({ messages: [{ id: "old", role: "user", content: "Stale history" }] });
    await history;
    expect(store.getState().threadId).toBeUndefined();
    expect(store.getState().messages[0].content).toBe("Explain this article");
    expect(store.getState().messages.some((message) => message.id === "old")).toBe(false);
  });

  it("keeps the new conversation and its error when old history fails after New chat", async () => {
    const store = await loadStore();
    let reject!: (error: unknown) => void;
    agent.getAgentThreadMessages.mockReturnValue(new Promise((_resolve, no) => { reject = no; }));
    await store.getState().initialize("wallet");
    const history = store.getState().loadThread("old-thread");
    store.getState().newChat();
    store.setState({ messages: [{ id: "new", role: "user", content: "New conversation", createdAt: "" }], error: "Current error" });
    reject(new ApiError("threadId not found", 404));
    await history;
    expect(store.getState().messages[0].id).toBe("new");
    expect(store.getState().error).toBe("Current error");
    expect(store.getState().isLoadingHistory).toBe(false);
  });

  it("keeps the newest thread when an older selection resolves last", async () => {
    const store = await loadStore();
    const pending = new Map<string, (value: unknown) => void>();
    agent.getAgentThreadMessages.mockImplementation((id: string) => new Promise((resolve) => { pending.set(id, resolve); }));
    await store.getState().initialize("wallet");
    const old = store.getState().loadThread("old");
    const latest = store.getState().loadThread("latest");
    pending.get("latest")!({ messages: [{ id: "latest", role: "user", content: "Latest" }] });
    await latest;
    pending.get("old")!({ messages: [{ id: "old", role: "user", content: "Old" }] });
    await old;
    expect(store.getState().threadId).toBe("latest");
    expect(store.getState().messages[0].id).toBe("latest");
  });

  it("keeps the saved thread shortcut on a 401 while restoring", async () => {
    const store = await loadStore();
    agent.getAgentThreadMessages.mockRejectedValue(new ApiError("Authentication required", 401));
    seedRecent("wallet-1", "thread-1");
    await store.getState().initialize("wallet-1");
    expect(savedIds("wallet-1")).toEqual(["thread-1"]);
    expect(store.getState().recentThreads.map((item) => item.id)).toEqual(["thread-1"]);
    expect(store.getState().error).toBeTruthy();
  });

  it("keeps the saved thread shortcut on a transport failure", async () => {
    const store = await loadStore();
    agent.getAgentThreadMessages.mockRejectedValue(new Error("network down"));
    seedRecent("wallet-1", "thread-1");
    await store.getState().initialize("wallet-1");
    expect(savedIds("wallet-1")).toEqual(["thread-1"]);
  });

  it("drops the saved shortcut when the thread is gone", async () => {
    const store = await loadStore();
    agent.getAgentThreadMessages.mockRejectedValue(new ApiError("threadId not found", 400));
    seedRecent("wallet-1", "thread-gone");
    await store.getState().initialize("wallet-1");
    expect(savedIds("wallet-1")).toEqual([]);
  });

  it("sends the picked chat model with each message, and none before a pick", async () => {
    const store = await loadStore();
    store.getState().newChat("wallet");
    await store.getState().sendMessage("Hi", "wallet");
    expect(agent.streamAgentMessage.mock.calls[0][0]).not.toHaveProperty("model");
    const picked = await loadStore();
    picked.getState().newChat("wallet");
    picked.getState().setModel("claude-opus");
    await picked.getState().sendMessage("Again", "wallet");
    expect(agent.streamAgentMessage.mock.calls[1][0].model).toBe("claude-opus");
  });
});

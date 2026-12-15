// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentStreamEvent, ExecutionPreparedTransaction, PrepareExecutionRequest } from "@/types";

const services = vi.hoisted(() => ({
  prepareExecution: vi.fn(),
  getAgentThreadMessages: vi.fn(),
  streamAgentMessage: vi.fn(),
}));
vi.mock("@/services", () => ({
  prepareExecution: services.prepareExecution,
  confirmExecution: vi.fn(),
  createBasket: vi.fn(),
  getExecutionQuote: vi.fn(),
  prepareBasket: vi.fn(),
  refreshExecutionQuote: vi.fn(),
}));
vi.mock("@/services/agent-service", () => ({
  getAgentThreadMessages: services.getAgentThreadMessages,
  streamAgentMessage: services.streamAgentMessage,
}));

const { resolveSolanaWallet } = await import("@/services/wallet-selection");
const { invalidateWalletSession } = await import("@/services/wallet-session");
const { useExecutionStore } = await import("@/store/execution-store");
const { useAgentStore } = await import("@/store/agent-store");

type ResolveArgs = Parameters<typeof resolveSolanaWallet>;
/** Only the fields wallet selection reads: linked accounts and connected wallet addresses. */
const user = (id: string, accounts: Array<{ chainType: string; address: string }>) =>
  ({ id, linkedAccounts: accounts.map((account) => ({ type: "wallet", ...account })) }) as unknown as ResolveArgs[1];
const connected = (...addresses: string[]) => addresses.map((address) => ({ address })) as unknown as ResolveArgs[0];

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => { resolve = yes; });
  return { promise, resolve };
}

beforeEach(() => {
  for (const mock of Object.values(services)) mock.mockReset();
  localStorage.clear();
});

describe("wallet selection", () => {
  it("only offers Solana wallets linked to the session", () => {
    const owner = user("user", [{ chainType: "solana", address: "owned" }, { chainType: "ethereum", address: "other-chain" }]);
    const result = resolveSolanaWallet(connected("stranger", "other-chain", "owned"), owner);
    expect(result.linked.map((wallet) => wallet.address)).toEqual(["owned"]);
    expect(result.active?.address).toBe("owned");
    expect(resolveSolanaWallet(connected("owned"), null).active).toBeUndefined();
  });

  it("does not silently switch accounts when the selected wallet is disconnected", () => {
    const owner = user("user", ["embedded", "external"].map((address) => ({ chainType: "solana", address })));
    const selection = { userId: "user", address: "external" };
    expect(resolveSolanaWallet(connected("embedded"), owner, selection).active).toBeUndefined();
    expect(resolveSolanaWallet(connected("embedded", "external"), owner, selection).active?.address).toBe("external");
    expect(resolveSolanaWallet(connected("embedded"), owner, { userId: "previous-user", address: "external" }).active?.address).toBe("embedded");
  });
});

describe("wallet session changes", () => {
  it("keeps a trade prepared for a signed-out session cleared", async () => {
    const old = deferred<ExecutionPreparedTransaction>();
    services.prepareExecution.mockReturnValue(old.promise);
    const pending = useExecutionStore.getState().prepareTrade({ wallet: "old", quoteId: "quote" } as PrepareExecutionRequest);
    invalidateWalletSession();
    useExecutionStore.getState().resetAll();
    old.resolve({ transaction: "old-transaction" } as ExecutionPreparedTransaction);
    await pending;
    expect(useExecutionStore.getState().prepared).toBeUndefined();
    expect(useExecutionStore.getState().isLoading).toBe(false);
  });

  it("drops late agent events and history instead of showing them to the next account", async () => {
    const history = deferred<{ messages: Array<{ id: string }> }>();
    const stream = deferred<void>();
    let onEvent: ((event: AgentStreamEvent) => void) | undefined;
    services.getAgentThreadMessages.mockReturnValue(history.promise);
    services.streamAgentMessage.mockImplementation((_request: unknown, callback: (event: AgentStreamEvent) => void) => {
      onEvent = callback;
      return stream.promise;
    });
    const store = useAgentStore;
    await store.getState().initialize("old");
    const loading = store.getState().loadThread("old-thread");
    const sending = store.getState().sendMessage("hello", "old");
    invalidateWalletSession();
    await store.getState().initialize("new");
    onEvent?.({ type: "turn_started", threadId: "old-thread", message: { id: "old" } } as AgentStreamEvent);
    history.resolve({ messages: [{ id: "old-message" }] });
    stream.resolve();
    await Promise.all([loading, sending]);
    expect(store.getState().walletAddress).toBe("new");
    expect(store.getState().threadId).toBeUndefined();
    expect(store.getState().messages).toHaveLength(0);
    expect(store.getState().recentThreads).toHaveLength(0);
    expect(store.getState().lastRequest).toBeUndefined();
  });
});

// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

type Status = { enabled: boolean; network: "mainnet"; appId: string | null; userId: string | null; privateAddress: string | null };
type Options = { status?: Status; address?: string; linkFails?: boolean; openGate?: Promise<unknown>; txState?: string; workerFails?: boolean };

const linked: Status = { enabled: true, network: "mainnet", appId: "app", userId: "user", privateAddress: "private-1" };

/** A fresh store whose worker client, API and snapshot marker are stand-ins. */
async function store({ status, address = "private-1", linkFails = false, openGate, txState = "landed", workerFails = false }: Options = {}) {
  const calls: Array<[string, ...unknown[]]> = [];
  const clients: Array<{ terminated: boolean }> = [];
  const marks: boolean[] = [];
  class PrivateVaultClient {
    terminated = false;
    constructor() {
      if (workerFails) throw new Error("workers blocked");
      clients.push(this);
    }
    async open(signature: Uint8Array, wallet: string) {
      calls.push(["open", wallet, signature.length]);
      if (openGate) await openGate;
      return { address };
    }
    async request(request: { type: string }) {
      calls.push([request.type]);
      if (request.type === "linkProof") return { message: "m", signature: "s" };
      if (request.type === "balances") return { usdc: "2500000" };
      if (request.type === "cashOut") return { state: "pending", signature: "sig", blockhash: "hash" };
      if (request.type === "txStatus") return { state: txState };
      return { registered: true };
    }
    terminate() { this.terminated = true; }
  }
  vi.resetModules();
  vi.doMock("@/services/private-balance/private-balance-service", () => ({
    getPrivateBalanceStatus: async () => status ?? { enabled: true, network: "mainnet", appId: "app", userId: "user", privateAddress: null },
    linkPrivateAccount: async (wallet: string, proof: { message: string }) => {
      calls.push(["link", wallet, proof.message]);
      if (linkFails) throw new Error("link refused");
      return { privateAddress: address };
    },
  }));
  vi.doMock("@/services/private-balance/vault-client", () => ({ PrivateVaultClient, PrivateVaultError: class extends Error {} }));
  vi.doMock("@/services/private-balance/snapshot-store", () => ({ markSnapshotsSaved: () => { marks.push(true); } }));
  const { usePrivateBalanceStore } = await import("@/store/private-balance-store");
  const state = () => usePrivateBalanceStore.getState();
  const unlock = () => state().unlock({ wallet: "wallet-1", getToken: async () => "token", sign: async () => new Uint8Array(64).fill(9) });
  const steps = () => calls.map((call) => call[0]);
  await state().load("wallet-1", async () => "token");
  return { state, subscribe: usePrivateBalanceStore.subscribe, calls, steps, clients, marks, unlock };
}

afterEach(() => {
  for (const path of ["@/services/private-balance/private-balance-service", "@/services/private-balance/vault-client", "@/services/private-balance/snapshot-store"]) vi.doUnmock(path);
});

describe("private balance store", () => {
  it("registers, links and reads the balance on a first unlock, in that order", async () => {
    const app = await store();
    expect(app.state().phase).toBe("locked");
    await app.unlock();
    expect(app.steps()).toEqual(["open", "register", "linkProof", "link", "balances"]);
    expect(app.state()).toMatchObject({ phase: "open", usdc: "2500000", privateAddress: "private-1" });
    app.state().lock();
  });

  it("skips registration when a returning wallet opens the same account", async () => {
    const app = await store({ status: linked });
    await app.unlock();
    expect(app.steps()).toEqual(["open", "balances"]);
    expect(app.state().phase).toBe("open");
    app.state().lock();
  });

  it("stops a wallet that opens a different account than the one on record before anything is registered", async () => {
    const app = await store({ address: "private-OTHER", status: linked });
    await app.unlock();
    expect(app.steps()).toEqual(["open"]);
    expect(app.state()).toMatchObject({ phase: "locked", error: "mismatch", usdc: undefined });
    expect(app.clients[0].terminated).toBe(true);
  });

  it("leaves the balance locked and the worker closed after a failed link", async () => {
    const app = await store({ linkFails: true });
    await app.unlock();
    expect(app.state()).toMatchObject({ phase: "locked", error: "failed" });
    expect(app.clients[0].terminated).toBe(true);
  });

  it("ends the worker and drops the balance on lock and on a wallet change", async () => {
    const app = await store();
    await app.unlock();
    app.state().lock();
    expect(app.clients[0].terminated).toBe(true);
    expect(app.state()).toMatchObject({ phase: "locked", usdc: undefined });

    await app.unlock();
    expect(app.state().phase).toBe("open");
    app.state().reset();
    expect(app.clients[1].terminated).toBe(true);
    expect(app.state()).toMatchObject({ phase: "unknown", wallet: undefined });
    await expect(app.state().cashOut("1")).rejects.toThrow(/Unlock your private balance first/);
  });

  it("ends the worker that already holds the key when the user signs out mid-unlock, and goes no further", async () => {
    let release!: () => void;
    const app = await store({ openGate: new Promise<void>((resolve) => { release = resolve; }) });
    const unlocking = app.unlock();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(app.clients).toHaveLength(1);
    app.state().reset();
    expect(app.clients[0].terminated).toBe(true);
    release();
    await unlocking;
    expect(app.steps()).toEqual(["open"]);
    expect(app.state()).toMatchObject({ phase: "unknown", usdc: undefined });
  });

  it("reads a pending cash out's transaction and refreshes once it settles", async () => {
    const app = await store({ status: linked });
    await app.unlock();
    expect(await app.state().cashOut("1")).toEqual({ state: "pending", signature: "sig", blockhash: "hash" });
    app.calls.length = 0;
    expect(await app.state().cashOutStatus("sig", "hash")).toBe("landed");
    expect(app.steps()).toEqual(["txStatus", "balances"]);
    app.state().lock();
    await expect(app.state().cashOutStatus("sig", "hash")).rejects.toThrow(/Unlock your private balance first/);
  });

  it("reuses a warmed worker for the unlock, and the warm worker holds nothing until the signature", async () => {
    const app = await store({ status: linked });
    app.state().prewarm(async () => "token");
    app.state().prewarm(async () => "token");
    expect(app.clients).toHaveLength(1);
    expect(app.steps()).toEqual(["warm"]);
    await app.unlock();
    expect(app.clients).toHaveLength(1);
    expect(app.steps()).toEqual(["warm", "open", "balances"]);
    expect(app.state().phase).toBe("open");
    app.state().prewarm(async () => "token");
    // No warming once open.
    expect(app.clients).toHaveLength(1);
    app.state().lock();
  });

  it("ends a warmed worker on sign-out", async () => {
    const app = await store();
    app.state().prewarm(async () => "token");
    app.state().reset();
    expect(app.clients[0].terminated).toBe(true);
  });

  it("reports each unlock step and clears it when done", async () => {
    const watch = (app: Awaited<ReturnType<typeof store>>) => {
      const seen: string[] = [];
      const stop = app.subscribe((state) => { if (state.step && seen.at(-1) !== state.step) seen.push(state.step); });
      return { seen, stop };
    };
    const app = await store();
    const first = watch(app);
    await app.unlock();
    first.stop();
    expect(first.seen).toEqual(["signing", "opening", "registering", "reading"]);
    expect(app.state().step).toBeUndefined();
    app.state().lock();

    const returning = await store({ status: linked });
    const again = watch(returning);
    await returning.unlock();
    again.stop();
    // A returning account also shows the read.
    expect(again.seen).toEqual(["signing", "opening", "reading"]);
    returning.state().lock();
  });

  it("marks the device before the worker can save a snapshot", async () => {
    const app = await store();
    await app.unlock();
    expect(app.marks).toHaveLength(1);
    app.state().lock();
  });

  it("leaves the balance locked with an error, not stuck unlocking, when the browser refuses workers", async () => {
    const app = await store({ workerFails: true });
    app.state().prewarm(async () => "token");
    await app.unlock();
    expect(app.state()).toMatchObject({ phase: "locked", error: "failed", step: undefined });
  });

  it("stays hidden when the server reports the feature off", async () => {
    const app = await store({ status: { enabled: false, network: "mainnet", appId: null, userId: null, privateAddress: null } });
    expect(app.state().phase).toBe("unavailable");
    await app.unlock();
    expect(app.calls).toEqual([]);
  });
});

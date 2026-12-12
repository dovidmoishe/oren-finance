import { describe, expect, it, vi } from "vitest";
import type { FromWorker } from "@/services/private-balance/protocol";

const worker = vi.hoisted(() => ({ current: undefined as unknown }));
vi.mock("@/services/api-client", () => ({ buildApiUrl: () => new URL("https://api.oren.test/api/") }));
vi.mock("@/services/private-balance/start-worker", () => ({ startPrivateBalanceWorker: () => worker.current }));

const { PrivateVaultClient, PrivateVaultError } = await import("@/services/private-balance/vault-client");

/** What the page posts, loosely typed so the test can read any field. */
type PostedMessage = { id?: number; tokenFor?: number; token?: string | null; request?: { type: string; signature?: Uint8Array; wallet?: string; baseUrl?: string } };
type Posted = { message: PostedMessage; transfer: Transferable[] };

function fakeWorker() {
  const fake = {
    posted: [] as Posted[],
    terminated: false,
    onmessage: null as ((event: MessageEvent<FromWorker>) => void) | null,
    onerror: null as ((event: ErrorEvent) => void) | null,
    postMessage(message: PostedMessage, transfer: Transferable[] = []) {
      // A real worker detaches transferred buffers; copy first, as the worker would receive it.
      const received = message.request?.signature ? { ...message, request: { ...message.request, signature: Uint8Array.from(message.request.signature) } } : message;
      fake.posted.push({ message: received, transfer });
    },
    terminate() { fake.terminated = true; },
    answer(data: unknown) { fake.onmessage!({ data } as MessageEvent<FromWorker>); },
  };
  return fake;
}

function vaultClient(getToken: () => Promise<string | null> = async () => "token") {
  const fake = fakeWorker();
  worker.current = fake;
  return { worker: fake, client: new PrivateVaultClient(getToken) };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

describe("the page's handle on the private balance worker", () => {
  it("hands the signature to the worker and wipes the page copy", async () => {
    const { worker, client } = vaultClient();
    const signature = Uint8Array.from({ length: 64 }, (_, index) => index + 1);
    const opening = client.open(signature, "wallet-1");
    expect(signature.every((byte) => byte === 0)).toBe(true);
    const { message, transfer } = worker.posted[0];
    expect(message.request?.type).toBe("open");
    expect(message.request?.wallet).toBe("wallet-1");
    // Only the worker resolves the destination.
    expect(message.request?.baseUrl).toBeUndefined();
    expect(message.request?.signature?.[0]).toBe(1);
    // The bytes are transferred, not copied.
    expect(transfer).toHaveLength(1);
    worker.answer({ id: message.id, ok: true, result: { address: "private-1" } });
    expect((await opening).address).toBe("private-1");
  });

  it("matches answers to their requests and carries maybeSent on failures", async () => {
    const { worker, client } = vaultClient();
    const balances = client.request({ type: "balances" });
    const cashOut = client.request({ type: "cashOut", amountAtomic: "5" });
    const [first, second] = worker.posted.map((entry) => entry.message.id);
    worker.answer({ id: second, ok: false, error: { message: "relay refused", maybeSent: true } });
    worker.answer({ id: first, ok: true, result: { usdc: "7" } });
    expect((await balances).usdc).toBe("7");
    const error = await cashOut.catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(PrivateVaultError);
    expect(error).toMatchObject({ maybeSent: true, message: expect.stringMatching(/relay refused/) });
  });

  it("gives the worker a session token only when it asks, and none after it is closed", async () => {
    const getToken = vi.fn(async () => "fresh-token");
    const { worker, client } = vaultClient(getToken);
    worker.answer({ needToken: 4 });
    await tick();
    expect(getToken).toHaveBeenCalledTimes(1);
    expect(worker.posted.at(-1)!.message).toEqual({ tokenFor: 4, token: "fresh-token" });
    client.terminate();
    const before = worker.posted.length;
    worker.answer({ needToken: 5 });
    await tick();
    expect(worker.posted).toHaveLength(before);
  });

  it("ends the worker on lock and fails anything still waiting", async () => {
    const { worker, client } = vaultClient();
    const waiting = client.request({ type: "balances" });
    client.terminate();
    expect(worker.terminated).toBe(true);
    await expect(waiting).rejects.toThrow(/locked/);
    await expect(client.request({ type: "balances" })).rejects.toThrow(/locked/);
  });
});

it("wipes both signature buffers when the worker cannot accept a transfer", async () => {
  const { client, worker } = vaultClient();
  const signature = new Uint8Array(64).fill(7);
  let transferred: Uint8Array | undefined;
  worker.postMessage = (message) => {
    transferred = message.request?.signature;
    throw new Error("transfer failed");
  };
  await expect(client.open(signature, "wallet")).rejects.toThrow("transfer failed");
  expect(signature).toEqual(new Uint8Array(64));
  expect(transferred).toEqual(new Uint8Array(64));
});

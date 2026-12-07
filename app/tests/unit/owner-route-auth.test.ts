import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareBasket, listLimitOrders } from "@/services/execution-service";
import { setSessionTokenProvider } from "@/services/session-token";
import { getVaults, prepareVaultLock, prepareVaultUnlock } from "@/services/vault-service";
import { getExecutionTrackingStatus } from "@/services/volume-service";
import type { VaultLockIntent, VaultUnlockIntent } from "@/types";

/** Owner-only API routes reject requests without the Privy session token. */
const fetchMock = vi.fn<typeof fetch>();

function lastRequest() {
  const [url, init] = fetchMock.mock.calls.at(-1)!;
  return { url: String(url), init: init!, headers: new Headers(init?.headers) };
}

beforeEach(() => {
  fetchMock.mockResolvedValue(Response.json({ walletAddress: "wallet", totalLockedValueUsd: 0, positions: [], programLive: true }));
  vi.stubGlobal("fetch", fetchMock);
  setSessionTokenProvider(async () => "session-token");
});

afterEach(() => {
  setSessionTokenProvider(undefined);
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const calls: Array<[string, () => Promise<unknown>, string]> = [
  ["getExecutionTrackingStatus", () => getExecutionTrackingStatus("exec-1"), "/execution/exec-1/status"],
  ["prepareBasket", () => prepareBasket({ basketId: "basket-1", wallet: "wallet" }), "/execution/basket/prepare"],
  ["listLimitOrders", () => listLimitOrders("wallet"), "/execution/limit-orders/wallet"],
  ["getVaults", () => getVaults("wallet"), "/vaults/wallet"],
  ["prepareVaultLock", () => prepareVaultLock({ wallet: "wallet" } as unknown as VaultLockIntent), "/vaults/prepare-lock"],
  ["prepareVaultUnlock", () => prepareVaultUnlock({ wallet: "wallet" } as unknown as VaultUnlockIntent), "/vaults/prepare-unlock"],
];

describe("owner-only API calls", () => {
  it.each(calls)("%s sends the session bearer token", async (_name, call, path) => {
    await call();
    const request = lastRequest();
    expect(request.url).toContain(path);
    expect(request.headers.get("Authorization")).toBe("Bearer session-token");
  });

  it("waits for a session that signs in during the same commit", async () => {
    setSessionTokenProvider(undefined);
    const pending = listLimitOrders("wallet");
    setSessionTokenProvider(async () => "late-token");
    await pending;
    expect(lastRequest().headers.get("Authorization")).toBe("Bearer late-token");
  });
});

// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

const tick = () => new Promise((resolve) => setImmediate(resolve));

/** A fresh snapshot module over a fake localStorage and an IndexedDB that refuses to open. */
async function snapshotModule({ marker = false, fail = false } = {}) {
  const local = new Map<string, string>(marker ? [["oren.privateBalance.snapshots", "1"]] : []);
  const deleted: string[] = [];
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => local.get(key) ?? null,
      setItem: (key: string, value: string) => local.set(key, value),
      removeItem: (key: string) => local.delete(key),
    },
  });
  vi.stubGlobal("indexedDB", {
    open() { throw new Error("storage blocked"); },
    deleteDatabase(name: string) {
      if (fail) throw new Error("storage blocked");
      deleted.push(name);
      const request: { onsuccess?: () => void } = {};
      setImmediate(() => request.onsuccess?.());
      return request;
    },
  });
  vi.resetModules();
  return { ...(await import("@/services/private-balance/snapshot-store")), local, deleted };
}

afterEach(() => vi.unstubAllGlobals());

describe("private balance snapshots on this device", () => {
  it("hashes the wallet into the key, so the address is not stored in plain text", async () => {
    const { snapshotKey } = await snapshotModule();
    const key = await snapshotKey("https://api.oren.finance/", "Wallet111", 0);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key).not.toContain("Wallet111");
    expect(await snapshotKey("https://api.oren.finance", "Wallet111", 0)).toBe(key);
    expect(await snapshotKey("https://api.oren.finance", "Wallet222", 0)).not.toBe(key);
  });

  it("never breaks an unlock on a storage failure: load finds nothing and save is skipped", async () => {
    const { snapshotStore } = await snapshotModule();
    const store = snapshotStore("key");
    expect(await store.load()).toBeUndefined();
    await expect(store.save("sealed")).resolves.toBeUndefined();
  });

  it("deletes the snapshots on sign-out only when this device saved some", async () => {
    const none = await snapshotModule();
    none.forgetSnapshots();
    expect(none.deleted).toEqual([]);

    const saved = await snapshotModule();
    saved.markSnapshotsSaved();
    saved.forgetSnapshots();
    expect(saved.deleted).toEqual(["oren-private-balance"]);
    await tick();
    expect(saved.local.has("oren.privateBalance.snapshots")).toBe(false);

    const blocked = await snapshotModule({ marker: true, fail: true });
    blocked.forgetSnapshots();
    // Kept, so the next sign-out tries again.
    expect(blocked.local.get("oren.privateBalance.snapshots")).toBe("1");
  });
});

/**
 * Keeps the private account's balance snapshot on this device, so an unlock
 * only reads pool history that is new since the last one.
 *
 * The SDK seals the snapshot with the account's viewing key before it gets
 * here, so what is stored can only be read after the wallet signs again. It
 * holds no spending key and never leaves the browser. It is kept across locks
 * and deleted on sign-out.
 *
 * The worker reads and writes it; the page only deletes it. Every step is
 * optional: if storage is unavailable or fails, the unlock reads the full
 * history instead.
 */
import type { SolanaSnapshotStore } from "@gloamtrade/sdk/solana";

const DB_NAME = "oren-private-balance";
const STORE = "snapshots";
/** Set on the page once an unlock has saved a snapshot, so sign-out only touches storage when there is something to delete. */
const MARKER = "oren.privateBalance.snapshots";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Private balance storage is busy."));
  });
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

/**
 * The storage key: a hash of the API origin, the wallet and the account index,
 * so the wallet address is not written to storage in plain text.
 */
export async function snapshotKey(baseUrl: string, wallet: string, accountIndex: number): Promise<string> {
  const bytes = new TextEncoder().encode(`oren-private-snapshot:v1:${new URL(baseUrl).origin}:${wallet}:${accountIndex}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The SDK's snapshot store, backed by IndexedDB. Never throws. */
export function snapshotStore(key: string): SolanaSnapshotStore {
  return {
    async load() {
      try {
        const value = await run("readonly", (store) => store.get(key));
        return typeof value === "string" ? value : undefined;
      } catch {
        return undefined;
      }
    },
    async save(snapshot) {
      try {
        await run("readwrite", (store) => store.put(snapshot, key));
      } catch {
        // The next unlock reads the full history instead.
      }
    },
  };
}

/** Notes, on the page, that this device now holds a snapshot. */
export function markSnapshotsSaved() {
  try {
    window.localStorage.setItem(MARKER, "1");
  } catch {
    // Without the marker, sign-out cannot tell there is something to delete; the snapshot stays sealed.
  }
}

/** Deletes every snapshot on this device. Called on sign-out, after the worker has ended. */
export function forgetSnapshots() {
  try {
    if (window.localStorage.getItem(MARKER) !== "1") return;
    // Completes once any open connection closes; the worker that held one has already ended.
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => {
      try {
        window.localStorage.removeItem(MARKER);
      } catch {
        // Leave the marker; the next sign-out deletes again.
      }
    };
  } catch {
    // Storage is unavailable, so nothing was saved here either.
  }
}

"use client";

import { create } from "zustand";
import {
  getPrivateBalanceStatus,
  linkPrivateAccount,
  type PrivateBalanceStatus,
} from "@/services/private-balance/private-balance-service";
import { privateBalanceDebug } from "@/services/private-balance/debug";
import { markSnapshotsSaved } from "@/services/private-balance/snapshot-store";
import { PrivateVaultClient, PrivateVaultError } from "@/services/private-balance/vault-client";

/** How long an open private balance stays open without being used. */
export const PRIVATE_BALANCE_IDLE_MS = 15 * 60_000;

export type PrivateBalancePhase =
  /** Not checked yet, or no wallet. */
  | "unknown"
  /** Switched off on the server. */
  | "unavailable"
  | "locked"
  | "opening"
  | "open";

/** Where an unlock is, so the tile can say what it is waiting for. */
export type UnlockStep =
  | "signing"
  | "opening"
  /** First unlock only: registering the account on Solana and linking it to Oren. */
  | "registering"
  | "reading";

/** How long a warmed worker that was never used stays loaded. */
const WARM_IDLE_MS = 2 * 60_000;

export type PrivateBalanceError =
  /** The wallet opened a different private account than the one on record. */
  | "mismatch"
  | "failed";

type Unlock = {
  wallet: string;
  getToken: () => Promise<string | null>;
  /** Asks the wallet to sign the fixed account message. */
  sign: (wallet: string) => Promise<Uint8Array>;
};

interface PrivateBalanceState {
  phase: PrivateBalancePhase;
  wallet?: string;
  privateAddress?: string;
  /** USDC in base units (6 decimals), as a string. */
  usdc?: string;
  refreshing: boolean;
  /** Set while `phase` is "opening". */
  step?: UnlockStep;
  error?: PrivateBalanceError;
  /** A technical reason for `failed`, shown under the plain message. */
  errorDetail?: string;
  load: (wallet: string, getToken: () => Promise<string | null>) => Promise<void>;
  /**
   * Starts loading the worker before an unlock, on a sign of intent such as a
   * hover over Unlock. It holds no key until the unlock hands it a signature.
   */
  prewarm: (getToken: () => Promise<string | null>) => void;
  unlock: (input: Unlock) => Promise<void>;
  refresh: () => Promise<void>;
  cashOut: (amountAtomic: string) => Promise<{ state: "landed" | "pending"; signature: string; blockhash?: string }>;
  /** Where a sent cash out stands. Refreshes the balance once it has settled. */
  cashOutStatus: (signature: string, blockhash?: string) => Promise<"landed" | "failed" | "dropped" | "pending">;
  lock: () => void;
  reset: () => void;
}

// The worker handle and timers live outside the store: nothing here is state a
// component should render, and the store never holds key material.
let client: PrivateVaultClient | undefined;
/** A worker still being unlocked. It already holds the key, so a lock or sign-out must end it too. */
let opening: PrivateVaultClient | undefined;
/** A worker loaded ahead of an unlock. No key yet. */
let warm: PrivateVaultClient | undefined;
let warmTimer: ReturnType<typeof setTimeout> | undefined;

function dropWarm() {
  clearTimeout(warmTimer);
  warmTimer = undefined;
  warm?.terminate();
  warm = undefined;
}

/** The warmed worker, if there is one, handed over so it is not dropped as idle. */
function takeWarm(): PrivateVaultClient | undefined {
  const taken = warm;
  clearTimeout(warmTimer);
  warmTimer = undefined;
  warm = undefined;
  return taken;
}
let idleTimer: ReturnType<typeof setTimeout> | undefined;
/** Bumped whenever the wallet or lock state changes, so a slow step cannot write into a newer session. */
let generation = 0;

function closeClient() {
  clearTimeout(idleTimer);
  idleTimer = undefined;
  client?.terminate();
  client = undefined;
  opening?.terminate();
  opening = undefined;
  dropWarm();
}

export const usePrivateBalanceStore = create<PrivateBalanceState>((set, get) => {
  const touch = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => get().lock(), PRIVATE_BALANCE_IDLE_MS);
  };

  return {
    phase: "unknown",
    refreshing: false,

    async load(wallet, getToken) {
      if (get().wallet === wallet && get().phase !== "unknown") return;
      closeClient();
      const mine = ++generation;
      set({ phase: "unknown", wallet, privateAddress: undefined, usdc: undefined, error: undefined, errorDetail: undefined });
      let status: PrivateBalanceStatus;
      try {
        status = await getPrivateBalanceStatus(wallet, await getToken());
      } catch {
        // The row stays hidden; the rest of the portfolio is unaffected.
        return;
      }
      if (mine !== generation) return;
      set({
        phase: status.enabled ? "locked" : "unavailable",
        privateAddress: status.privateAddress ?? undefined,
      });
    },

    prewarm(getToken) {
      if (get().phase !== "locked" || warm || opening || client) return;
      try {
        warm = new PrivateVaultClient(getToken);
      } catch {
        return; // The unlock tries again and reports the failure.
      }
      void warm.request({ type: "warm" }).catch(() => { /* The unlock loads it again if this failed. */ });
      warmTimer = setTimeout(dropWarm, WARM_IDLE_MS);
    },

    async unlock({ wallet, getToken, sign }) {
      if (get().phase !== "locked" || get().wallet !== wallet) return;
      const mine = ++generation;
      const current = () => mine === generation;
      set({ phase: "opening", step: "signing", error: undefined, errorDetail: undefined });
      // How long each step took, written to the console once the unlock ends,
      // only on a device that opted in (see privateBalanceDebug).
      const timings: string[] = [];
      let stepStarted = performance.now();
      const stepTo = (next: UnlockStep) => {
        timings.push(`${get().step} ${(performance.now() - stepStarted).toFixed(0)}ms`);
        stepStarted = performance.now();
        set({ step: next });
      };
      const report = (outcome: string) => {
        timings.push(`${get().step ?? "end"} ${(performance.now() - stepStarted).toFixed(0)}ms`);
        if (privateBalanceDebug()) console.info(`[private balance] unlock ${outcome}: ${timings.join(", ")}`);
      };
      let worker: PrivateVaultClient | undefined;
      // A lock, sign-out or wallet change ends the worker and stops the unlock at the next step.
      const stale = () => {
        if (current()) return false;
        worker?.terminate();
        if (opening === worker) opening = undefined;
        return true;
      };
      try {
        // Load the worker while the wallet asks for the signature, not after it.
        // It holds no key until open() hands it the signature. Created in here
        // so a browser that refuses workers lands in the error path below.
        worker = takeWarm() ?? new PrivateVaultClient(getToken);
        opening = worker;
        const status = await getPrivateBalanceStatus(wallet, await getToken());
        timings.push(`status ${(performance.now() - stepStarted).toFixed(0)}ms`);
        stepStarted = performance.now();
        if (!status.enabled || !status.appId || !status.userId) throw new Error("Private balance is not available.");
        if (stale()) return;
        const signature = await sign(wallet);
        if (stale()) {
          signature.fill(0);
          return;
        }
        stepTo("opening");
        // The worker may save a sealed snapshot from here on, so sign-out knows to delete it.
        markSnapshotsSaved();
        const { address } = await worker.open(signature, wallet);
        if (stale()) return;
        if (status.privateAddress && status.privateAddress !== address) {
          // The same wallet must always open the same account. If it did not,
          // stop before anything is registered or funded under the new one.
          worker.terminate();
          opening = undefined;
          set({ phase: "locked", step: undefined, error: "mismatch" });
          return;
        }
        if (!status.privateAddress) {
          stepTo("registering");
          await worker.request({ type: "register" });
          if (stale()) return;
          const proof = await worker.request({ type: "linkProof", appId: status.appId, userId: status.userId });
          if (stale()) return;
          await linkPrivateAccount(wallet, proof, await getToken());
          if (stale()) return;
        }
        stepTo("reading");
        const { usdc } = await worker.request({ type: "balances" });
        if (stale()) return;
        opening = undefined;
        client = worker;
        touch();
        report("done");
        set({ phase: "open", step: undefined, privateAddress: address, usdc });
      } catch (error) {
        if (current()) report("failed");
        worker?.terminate();
        if (opening === worker) opening = undefined;
        if (current())
          set({ phase: "locked", step: undefined, error: "failed", errorDetail: error instanceof Error ? error.message : undefined });
      }
    },

    async refresh() {
      const active = client;
      if (!active || get().phase !== "open" || get().refreshing) return;
      const mine = generation;
      set({ refreshing: true });
      try {
        const { usdc } = await active.request({ type: "balances" });
        if (mine === generation) {
          touch();
          set({ usdc });
        }
      } catch {
        // Keep the last balance on screen; the next refresh tries again.
      } finally {
        if (mine === generation) set({ refreshing: false });
      }
    },

    async cashOut(amountAtomic) {
      const active = client;
      if (!active || get().phase !== "open") throw new Error("Unlock your private balance first.");
      touch();
      try {
        return await active.request({ type: "cashOut", amountAtomic });
      } finally {
        void get().refresh();
      }
    },

    async cashOutStatus(signature, blockhash) {
      const active = client;
      if (!active || get().phase !== "open") throw new Error("Unlock your private balance first.");
      touch();
      const { state } = await active.request({ type: "txStatus", signature, blockhash });
      if (state !== "pending") void get().refresh();
      return state;
    },

    lock() {
      closeClient();
      generation++;
      if (get().phase === "open" || get().phase === "opening")
        set({ phase: "locked", step: undefined, usdc: undefined, refreshing: false });
    },

    reset() {
      closeClient();
      generation++;
      set({
        phase: "unknown",
        wallet: undefined,
        privateAddress: undefined,
        usdc: undefined,
        refreshing: false,
        step: undefined,
        error: undefined,
        errorDetail: undefined,
      });
    },
  };
});

export { PrivateVaultError };

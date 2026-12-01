"use client";

import { create } from "zustand";
import {
  getPrivateBalanceStatus,
  linkPrivateAccount,
  type PrivateBalanceStatus,
} from "@/services/private-balance/private-balance-service";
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
  error?: PrivateBalanceError;
  /** A technical reason for `failed`, shown under the plain message. */
  errorDetail?: string;
  load: (wallet: string, getToken: () => Promise<string | null>) => Promise<void>;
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

    async unlock({ wallet, getToken, sign }) {
      if (get().phase !== "locked" || get().wallet !== wallet) return;
      const mine = ++generation;
      const current = () => mine === generation;
      set({ phase: "opening", error: undefined, errorDetail: undefined });
      let worker: PrivateVaultClient | undefined;
      // A lock, sign-out or wallet change ends the worker and stops the unlock at the next step.
      const stale = () => {
        if (current()) return false;
        worker?.terminate();
        if (opening === worker) opening = undefined;
        return true;
      };
      try {
        const status = await getPrivateBalanceStatus(wallet, await getToken());
        if (!status.enabled || !status.appId || !status.userId) throw new Error("Private balance is not available.");
        const signature = await sign(wallet);
        if (!current()) return;
        worker = new PrivateVaultClient(getToken);
        opening = worker;
        const { address } = await worker.open(signature, wallet);
        if (stale()) return;
        if (status.privateAddress && status.privateAddress !== address) {
          // The same wallet must always open the same account. If it did not,
          // stop before anything is registered or funded under the new one.
          worker.terminate();
          opening = undefined;
          set({ phase: "locked", error: "mismatch" });
          return;
        }
        if (!status.privateAddress) {
          await worker.request({ type: "register" });
          if (stale()) return;
          const proof = await worker.request({ type: "linkProof", appId: status.appId, userId: status.userId });
          if (stale()) return;
          await linkPrivateAccount(wallet, proof, await getToken());
          if (stale()) return;
        }
        const { usdc } = await worker.request({ type: "balances" });
        if (stale()) return;
        opening = undefined;
        client = worker;
        touch();
        set({ phase: "open", privateAddress: address, usdc });
      } catch (error) {
        worker?.terminate();
        if (opening === worker) opening = undefined;
        if (current())
          set({ phase: "locked", error: "failed", errorDetail: error instanceof Error ? error.message : undefined });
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
        set({ phase: "locked", usdc: undefined, refreshing: false });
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
        error: undefined,
        errorDetail: undefined,
      });
    },
  };
});

export { PrivateVaultError };

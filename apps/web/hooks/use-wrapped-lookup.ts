"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { queryKeys } from "@/lib/query/keys";
import { ApiError } from "@/services/api-client";
import { readWrappedByAddress, startWrappedByAddress, type WrappedAddressResponse } from "@/services/wrapped-service";
import type { Wrapped, WrappedChoices, WrappedKind } from "@/types/wrapped";

export type Ready = { wrapped: Wrapped; choices: WrappedChoices; shareId?: string; token: string };

export type Phase =
  | { kind: "landing" }
  | { kind: "building"; scanned: number; total: number | null; token?: string }
  | ({ kind: "ready" } & Ready)
  | { kind: "empty"; year: number }
  | { kind: "failed"; reason?: "slow" | "limit"; message?: string };

/** First check, then 4s, 8s, and 15s. Six slow errors, or one limit, stops the poll. */
export const WRAPPED_POLL_BASE_MS = 2_000;
export const WRAPPED_POLL_CAP_MS = 15_000;
export const WRAPPED_POLL_MISSES = 6;

export const FAILURE_COPY = {
  slow: "The blockchain was slow to answer. Give it another go.",
  limit: "You've looked up enough wallets for now. You can open one you've already viewed, and another opens up as time passes.",
} as const;

export function wrappedPollDelay(misses: number) {
  return Math.min(WRAPPED_POLL_BASE_MS * 2 ** misses, WRAPPED_POLL_CAP_MS);
}

/** Why a request failed, in terms the person can act on. */
function failureReason(error: unknown): keyof typeof FAILURE_COPY {
  if (error instanceof ApiError && error.status === 429) return "limit";
  return "slow";
}

function failureMessage(error: unknown, reason: keyof typeof FAILURE_COPY) {
  if (reason === "limit" && error instanceof ApiError && error.message) return error.message;
  return FAILURE_COPY[reason];
}

function isAbort(error: unknown) {
  return error instanceof Error && (error.name === "AbortError" || error.name === "CancelledError");
}

function addressReady(status: Extract<WrappedAddressResponse, { status: "ready" }>): Ready {
  const shareId = status.wrapped.shareId ?? undefined;
  const ranks = status.wrapped.ranks ?? undefined;
  return {
    shareId,
    token: status.token,
    choices: status.choices,
    wrapped: {
      id: shareId ?? "address-preview",
      number: status.wrapped.number ?? 0,
      walletShort: status.wrapped.walletShort,
      stats: status.wrapped.stats,
      ...(ranks ? { ranks } : {}),
      createdAt: status.wrapped.createdAt,
    },
  };
}

function phaseFromAddress(status: WrappedAddressResponse): Phase {
  if (status.status === "ready") return { kind: "ready", ...addressReady(status) };
  if (status.status === "building") return { kind: "building", token: status.token, scanned: status.scanned, total: status.total };
  if (status.status === "empty") return { kind: "empty", year: status.year };
  return { kind: "failed" };
}

/**
 * Pasted-address Wrapped: start the scan, then poll that token until it is ready,
 * empty, or failed. The wait matches the previous timer: 2s, doubling on a slow
 * error up to 15s, and stopping after six of those or on the first limit.
 */
export function useWrappedLookup() {
  const client = useQueryClient();
  const [phase, setPhase] = useState<Phase>({ kind: "landing" });
  const [wallet, setWallet] = useState<string>();
  const token = phase.kind === "building" ? phase.token : undefined;
  // A new fetch clears the query's own failure count, so the run of misses lives here.
  const misses = useRef(0);

  useQuery({
    queryKey: queryKeys.wrapped.address(token ?? ""),
    queryFn: async ({ signal }) => {
      try {
        const status = await readWrappedByAddress(token!, undefined, signal);
        misses.current = 0;
        setPhase(phaseFromAddress(status));
        return status;
      } catch (error) {
        if (!isAbort(error)) {
          misses.current += 1;
          const reason = failureReason(error);
          if (reason !== "slow" || misses.current >= WRAPPED_POLL_MISSES) {
            setPhase({ kind: "failed", reason, message: failureMessage(error, reason) });
          }
        }
        throw error;
      }
    },
    enabled: Boolean(token),
    staleTime: Infinity,
    retry: false,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchIntervalInBackground: true,
    // False while a read is in flight, so the next wait starts after it settles.
    refetchInterval: (query) => {
      if (query.state.fetchStatus === "fetching") return false;
      const data = query.state.data;
      if (data && data.status !== "building") return false;
      const error = query.state.error;
      if (error && failureReason(error) !== "slow") return false;
      if (misses.current >= WRAPPED_POLL_MISSES) return false;
      return wrappedPollDelay(misses.current);
    },
  });

  const lookup = useCallback(async (address: string) => {
    misses.current = 0;
    setWallet(address);
    setPhase({ kind: "building", scanned: 0, total: null });
    try {
      const status = await startWrappedByAddress(address);
      if (status.status === "building") client.setQueryData(queryKeys.wrapped.address(status.token), status);
      setPhase(phaseFromAddress(status));
    } catch (error) {
      const reason = failureReason(error);
      setPhase({ kind: "failed", reason, message: failureMessage(error, reason) });
    }
  }, [client]);

  /** Reads the other kind. The caller starts the music only when this resolves. */
  const openKind = useCallback(async (ready: Ready, kind: WrappedKind) => {
    const status = await readWrappedByAddress(ready.token, kind);
    if (status.status !== "ready") throw new Error("not ready");
    const next = addressReady(status);
    setPhase({ kind: "ready", ...next });
    return next;
  }, []);

  const dismiss = useCallback(() => setPhase({ kind: "landing" }), []);

  return { phase, wallet, lookup, openKind, dismiss };
}

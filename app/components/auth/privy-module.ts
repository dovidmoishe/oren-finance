"use client";

import { useEffect, useState } from "react";
import { reloadOnceForChunkFailure } from "@/lib/chunk-reload";

/**
 * Privy (with its bundled wallet libraries) is the largest part of the app's
 * JavaScript, so it is downloaded on its own, once per page. This module owns
 * that download: its state, who is waiting on it, and what a failure means.
 * It never imports Privy statically.
 */
type PrivyModuleState = { status: "pending" } | { status: "loaded" } | { status: "failed" };

let privyModuleState: PrivyModuleState = { status: "pending" };
const privyModuleListeners = new Set<(state: PrivyModuleState) => void>();

function setPrivyModuleState(state: PrivyModuleState) {
  privyModuleState = state;
  for (const listener of privyModuleListeners) listener(state);
}

function subscribePrivyModule(listener: (state: PrivyModuleState) => void) {
  privyModuleListeners.add(listener);
  listener(privyModuleState);
  return () => {
    privyModuleListeners.delete(listener);
  };
}

function importPrivyAuth() {
  return import("@/components/auth/privy-auth")
    .then((mod) => {
      setPrivyModuleState({ status: "loaded" });
      return mod.PrivyAuth;
    })
    .catch(() => {
      setPrivyModuleState({ status: "failed" });
      return function PrivyAuthUnavailable() {
        return null;
      };
    });
}

let privyAuthModule: ReturnType<typeof importPrivyAuth> | undefined;

/** One download per page, shared by restore, sign-in intent and the dynamic component. */
export function loadPrivyAuth() {
  privyAuthModule ??= importPrivyAuth();
  return privyAuthModule;
}

/**
 * Whether the download finished, and the catalog key to show when it failed.
 * A failed download reloads the page once per deploy before giving up.
 */
export function usePrivyModule() {
  const [moduleLoaded, setModuleLoaded] = useState(false);
  const [restoreError, setRestoreError] = useState<string>();
  useEffect(() => {
    return subscribePrivyModule((state) => {
      if (state.status === "loaded") setModuleLoaded(true);
      if (state.status === "failed" && !reloadOnceForChunkFailure()) setRestoreError("auth.restoreSlow");
    });
  }, []);
  return { moduleLoaded, restoreError };
}

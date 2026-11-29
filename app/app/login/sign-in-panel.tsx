"use client";

import { useCallback } from "react";
import { AppProviders } from "../providers";

export function SignInPanel() {
  // A full page load, not a client-side route change. Privy keeps per-page state, and a
  // second provider mounted in the same page after /login's one unmounts never reported
  // ready, which left /app on "Sign-in is still loading" until a reload.
  const enterApp = useCallback((openDeposit: boolean) => {
    window.location.replace(openDeposit ? "/app?deposit=1" : "/app");
  }, []);

  return <AppProviders onSignedIn={enterApp} />;
}

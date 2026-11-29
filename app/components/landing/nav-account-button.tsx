"use client";

import { useSyncExternalStore } from "react";
import { browserHasPrivySession } from "@/components/auth/privy-session-hint";
import { ButtonLink } from "@/components/ui";
import { LaunchArrow } from "./launch-arrow";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

/**
 * The navbar's account button. A browser that holds a sign-in goes straight to the
 * dashboard; everyone else signs in. Read from storage without loading the wallet SDK,
 * so the server and first paint say "Sign in" until the browser can check.
 */
export function NavAccountButton({ className = "h-10 rounded-full px-4 text-sm font-medium" }: { className?: string }) {
  const signedIn = useSyncExternalStore(subscribe, browserHasPrivySession, () => false);
  return (
    <ButtonLink className={className} href={signedIn ? "/app" : "/login"} variant="primary">
      {signedIn ? "Dashboard" : "Sign in"} <LaunchArrow />
    </ButtonLink>
  );
}

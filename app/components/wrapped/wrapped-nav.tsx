"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { browserHasPrivySession } from "@/components/auth/privy-session-hint";
import { OrenLogo } from "@/components/brand/oren-logo";
import { LandingHeader } from "@/components/landing/landing-header";
import { buttonClassName } from "@/components/ui/button";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

/**
 * The Wrapped pages' navbar. Links into /app are plain anchors: /wrapped runs its own
 * sign-in, and a client-side move into /app would start a second one that never finishes.
 */
export function WrappedNav() {
  const signedIn = useSyncExternalStore(subscribe, browserHasPrivySession, () => false);
  return (
    <LandingHeader>
      <nav aria-label="Main navigation" className="agents-nav at-most-767:px-[16px]!">
        <Link aria-label="Oren home" className="flex items-center gap-2.5" href="/">
          <OrenLogo className="h-7 w-7" size={28} />
          <span className="text-[15px] font-semibold tracking-[0.16em]">OREN</span>
        </Link>
        <div className="agents-nav-links at-most-767:hidden">
          <a href="/app/markets">Markets</a>
          <Link href="/agents">Agents</Link>
          <Link href="/autonomous">Autonomous</Link>
          <Link aria-current="page" href="/wrapped">Wrapped</Link>
        </div>
        <a className={buttonClassName("primary", "md")} href={signedIn ? "/app" : "/login"}>
          {signedIn ? "Dashboard" : "Sign in"}
        </a>
      </nav>
    </LandingHeader>
  );
}

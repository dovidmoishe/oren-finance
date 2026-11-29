"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { browserHasPrivySession } from "@/components/auth/privy-session-hint";
import { OrenLogo } from "@/components/brand/oren-logo";
import { LandingHeader } from "@/components/landing/landing-header";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

/**
 * The card pages' navbar. Links into /app are plain anchors: /card runs its own sign-in,
 * and a client-side move into /app would start a second one that never finishes.
 */
export function CardNav() {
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
          <Link aria-current="page" href="/card">Card</Link>
        </div>
        <a
          className="inline-flex h-10 items-center rounded-full bg-valley-ink px-4 text-sm font-medium text-white transition-colors hover:bg-[#2b2620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          href={signedIn ? "/app" : "/login"}
        >
          {signedIn ? "Dashboard" : "Sign in"}
        </a>
      </nav>
    </LandingHeader>
  );
}

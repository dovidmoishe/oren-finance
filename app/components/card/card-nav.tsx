"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { browserHasPrivySession } from "@/components/auth/privy-session-hint";
import { OrenLogo } from "@/components/brand/oren-logo";
import { LandingHeader } from "@/components/landing/landing-header";
import { useT } from "@/i18n/i18n";
import { CARD_WALL_PATH } from "@/lib/x-card";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

/**
 * The card pages' navbar. Links into /app are plain anchors: /card runs its own sign-in,
 * and a client-side move into /app would start a second one that never finishes.
 */
export function CardNav() {
  const t = useT();
  const signedIn = useSyncExternalStore(subscribe, browserHasPrivySession, () => false);
  const onWall = usePathname() === CARD_WALL_PATH;
  return (
    <LandingHeader>
      <nav aria-label={t("card.nav.main")} className="agents-nav at-most-767:px-[16px]!">
        <Link aria-label={t("card.nav.home")} className="flex items-center gap-2.5" href="/">
          <OrenLogo className="h-7 w-7" size={28} />
          <span className="text-[15px] font-semibold uppercase tracking-[0.16em]">Oren</span>
        </Link>
        <div className="agents-nav-links at-most-767:hidden">
          <a href="/app/markets">{t("nav.markets")}</a>
          <Link href="/agents">{t("card.nav.agents")}</Link>
          <Link href="/autonomous">{t("nav.autonomous")}</Link>
          <Link aria-current={onWall ? undefined : "page"} href="/card">{t("card.nav.card")}</Link>
          <Link aria-current={onWall ? "page" : undefined} href={CARD_WALL_PATH}>{t("card.nav.wall")}</Link>
        </div>
        <a
          className="inline-flex h-10 items-center rounded-full bg-valley-ink px-4 text-sm font-medium text-white transition-colors hover:bg-[#2b2620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          href={signedIn ? "/app" : "/login"}
        >
          {signedIn ? t("nav.dashboard") : t("common.signIn")}
        </a>
      </nav>
    </LandingHeader>
  );
}

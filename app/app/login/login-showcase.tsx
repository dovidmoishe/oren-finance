"use client";

import { ArrowRight, Bot, ChartCandlestick, Map as MapIcon, Sparkles } from "lucide-react";
import Link from "next/link";
import { useT } from "@/i18n/i18n";

const TILES = [
  { href: "/app/markets", Icon: ChartCandlestick, title: "login.markets", body: "login.marketsBody" },
  { href: "/agents", Icon: Bot, title: "login.agents", body: "login.agentsBody" },
  { href: "/changelog", Icon: Sparkles, title: "login.changelog", body: "login.changelogBody" },
  { href: "/roadmap", Icon: MapIcon, title: "login.roadmap", body: "login.roadmapBody" },
] as const;

/** The painted side of /login on wide screens: the landing promise, then public pages to explore. */
export function LoginShowcase() {
  const t = useT();
  return (
    <div className="relative hidden min-w-0 flex-col justify-between pl-16 lg:flex">
      <span aria-hidden className="absolute -inset-y-14 left-0 w-px bg-white/55" />
      <span aria-hidden className="absolute -inset-y-14 left-16 w-px bg-white/55" />
      <div className="px-8 pt-[clamp(2.5rem,11vh,7.5rem)] xl:px-6">
        <h2 className="text-[clamp(2.75rem,4.1vw,4.75rem)] font-medium leading-[0.98] tracking-[-0.055em] text-balance">
          {t("login.headline")} <span className="block text-valley-muted">{t("login.headlineMuted")}</span>
        </h2>
        <p className="mt-7 max-w-[32rem] text-lg leading-relaxed tracking-[-0.01em] text-valley-ink/75 text-pretty">{t("login.body")}</p>
      </div>
      <nav aria-labelledby="login-explore" className="mt-14">
        <h2 id="login-explore" className="px-8 pb-4 text-xs font-medium uppercase tracking-[0.14em] text-valley-ink/80 xl:px-6">
          {t("login.explore")}
        </h2>
        <ul className="relative grid grid-cols-2 before:absolute before:-left-16 before:-right-14 before:top-0 before:h-px before:bg-white/55 xl:grid-cols-4">
          {TILES.map(({ href, Icon, title, body }) => (
            <li key={href} className="border-white/55 odd:border-r nth-[n+3]:border-t xl:border-r xl:nth-[n+3]:border-t-0 xl:last:border-r-0">
              <Link
                href={href}
                className="group flex h-full min-h-28 flex-col bg-white/35 p-6 xl:min-h-48 backdrop-blur-[3px] transition-colors hover:bg-white/70 focus-visible:bg-white/70 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
              >
                <span className="flex items-center gap-2.5 text-[17px] font-medium tracking-[-0.02em]">
                  <Icon aria-hidden className="size-[18px] text-brand" strokeWidth={1.75} />
                  {t(title)}
                </span>
                <span className="mt-3 hidden text-[13px] leading-relaxed text-valley-ink/70 text-pretty xl:block">{t(body)}</span>
                <span className="mt-auto pt-4 xl:pt-6">
                  <ArrowRight aria-hidden className="size-4 text-valley-ink/70 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" strokeWidth={1.75} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

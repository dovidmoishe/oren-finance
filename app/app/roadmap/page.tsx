import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AgentClientLinks } from "../agents/agent-clients";
import { OrenLogo } from "@/components/brand/oren-logo";
import { ButtonLink } from "@/components/ui";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingHeader } from "@/components/landing/landing-header";
import { LaunchArrow } from "@/components/landing/launch-arrow";
import { pageMetadata } from "@/lib/seo";
import { LEVELS, ROADMAP_UPDATED } from "./roadmap-data";
import { RoadmapMap } from "./roadmap-map";

export const metadata: Metadata = pageMetadata({
  title: "Roadmap",
  description: "What Oren has shipped and what comes next: autonomous trading, subscription tiers, and the Oren app on Seeker and the App Store.",
  path: "/roadmap",
  socialDescription: "One level at a time. See what Oren has shipped and what comes next.",
});

const shipped = LEVELS.filter((level) => level.stage === "shipped").length;

export default function RoadmapPage() {
  return <div className="relative min-h-screen overflow-x-clip bg-[#f9f9f7] text-valley-ink" id="top">
    <LandingHeader>
      <nav aria-label="Main navigation" className="agents-nav">
        <Link aria-label="Oren home" className="flex items-center gap-2.5" href="/">
          <OrenLogo className="h-7 w-7" size={28} />
          <span className="text-[15px] font-semibold tracking-[0.16em]">OREN</span>
        </Link>
        <div className="agents-nav-links">
          <Link className="transition-colors hover:text-valley-ink" href="/app/markets">Markets</Link>
          <Link className="transition-colors hover:text-valley-ink" href="/agents">Agents</Link>
          <Link className="transition-colors hover:text-valley-ink" href="/token">Token</Link>
          <Link aria-current="page" className="transition-colors hover:text-valley-ink" href="/roadmap">Roadmap</Link>
          <Link className="transition-colors hover:text-valley-ink" href="/changelog">Changelog</Link>
        </div>
        <div className="agents-nav-right">
          <AgentClientLinks />
          <ButtonLink className="h-10 rounded-full px-4 text-sm font-medium" href="/login" variant="primary">Sign in <LaunchArrow /></ButtonLink>
        </div>
      </nav>
    </LandingHeader>

    <main className="mx-auto max-w-[1280px] px-[48px] at-most-1023:px-[32px] at-most-767:px-[16px]">
      <section aria-labelledby="roadmap-heading" className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-[48px] gap-y-[22px] pb-[34px] pt-[30px] at-most-767:grid-cols-1 at-most-767:px-[4px] at-most-767:pb-[26px] at-most-767:pt-[22px]">
        <div>
          <p className="mb-[16px] font-mono text-[10px] uppercase tracking-[.1em] text-[#969083]">Roadmap · Updated {ROADMAP_UPDATED}</p>
          <h1 className="text-[clamp(2.5rem,4.6vw,4.25rem)] font-medium leading-[.98] tracking-[-.06em] text-balance" id="roadmap-heading">One level at a time.<span className="block text-[#69665f]">Here is the map.</span></h1>
        </div>
        <div className="w-[330px] pb-[6px] at-most-767:w-auto at-most-767:pb-0">
          <p className="text-[15px] leading-[1.65] tracking-[-.015em] text-pretty text-[#6c6962] at-most-767:text-[14px]">What we have shipped, what we are building now and what comes next. Tap a level to see what is in it.</p>
          <div className="mt-[18px]">
            <div className="flex items-center justify-between text-[12.5px] text-valley-muted"><span><strong className="font-medium text-valley-ink">{shipped}</strong> of {LEVELS.length} levels shipped</span><span className="font-mono text-[10.5px] tracking-[.06em]">{Math.round((shipped / LEVELS.length) * 100)}%</span></div>
            <div aria-hidden className="mt-[8px] h-[6px] overflow-hidden rounded-full bg-[#ebe7df]"><div className="h-full rounded-full bg-brand" style={{ width: `${(shipped / LEVELS.length) * 100}%` }} /></div>
            <ul aria-label="Legend" className="mt-[14px] flex flex-wrap gap-x-[16px] gap-y-[6px] text-[12px] text-valley-muted">
              <li className="flex items-center gap-[6px]"><span aria-hidden className="size-[7px] rounded-full bg-brand" />Shipped</li>
              <li className="flex items-center gap-[6px]"><span aria-hidden className="size-[7px] rounded-full bg-valley-ink" />Building now</li>
              <li className="flex items-center gap-[6px]"><span aria-hidden className="size-[7px] rounded-full bg-[#b9b1a5]" />Planned</li>
            </ul>
          </div>
        </div>
      </section>

      <RoadmapMap />
      <p className="mt-[14px] px-[4px] text-[12px] text-[#948a7c]">Future levels have no dates yet. Plans may change.</p>

      <section aria-labelledby="roadmap-feedback" className="mb-[100px] mt-[56px] flex flex-wrap items-center justify-between gap-[20px] rounded-[24px] bg-[#fdfcfa] px-[26px] py-[22px] shadow-[0_0_0_1px_rgb(40_30_60/.07)] at-most-767:mb-[64px] at-most-767:mt-[40px]">
        <div className="flex items-center gap-[14px]">
          <OrenLogo size={40} />
          <div>
            <h2 className="text-[16px] font-medium tracking-[-.02em]" id="roadmap-feedback">Always getting better.</h2>
            <p className="mt-[2px] text-[13.5px] text-valley-muted">Your feedback shapes the next level.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-[22px] gap-y-[6px]">
          <Link className="inline-flex min-h-[40px] items-center gap-[6px] text-[13.5px] font-medium text-brand-text underline-offset-4 hover:underline" href="/changelog">See every update <ArrowRight aria-hidden size={14} /></Link>
          <a className="inline-flex min-h-[40px] items-center gap-[6px] text-[13.5px] font-medium text-brand-text underline-offset-4 hover:underline" href="https://t.me/orendotfinance" rel="noopener noreferrer" target="_blank">Share feedback <ArrowRight aria-hidden size={14} /><span className="sr-only"> (opens in a new tab)</span></a>
        </div>
      </section>
    </main>
    <LandingFooter />
  </div>;
}

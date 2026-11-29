
import { ArrowUpRight as ArrowUpRightIcon } from "lucide-react";

import Link from "next/link";
import { AgentClientLinks } from "./agents/agent-clients";
import { LaunchArrow } from "@/components/landing/launch-arrow";
import { OrenLogo } from "@/components/brand/oren-logo";
import { ButtonLink } from "@/components/ui";
import { ProductFoundations } from "@/components/landing/product-foundations";
import { LandingHeader } from "@/components/landing/landing-header";
import { RidgelineHero } from "@/components/landing/ridgeline-hero";
import { AgentChatDemo } from "@/components/landing/agent-chat-demo";
import { TradePath } from "@/components/landing/trade-path";
import { LandingFaqCta } from "@/components/landing/landing-faq-cta";
import { LANDING_FAQ } from "@/components/landing/landing-faq-data";
import { LandingFooter } from "@/components/landing/landing-footer";
import { JsonLd } from "@/components/seo/json-ld";
import { DEFAULT_DESCRIPTION, HOME_TITLE, faqJsonLd, pageMetadata, siteJsonLd } from "@/lib/seo";
import { getCommunityCount } from "@/lib/community";

export const metadata = pageMetadata({ title: { absolute: HOME_TITLE }, description: DEFAULT_DESCRIPTION, path: "/" });

/** Abstract avatars in the painting's colors. Real people's faces are never shown here. */
const COMMUNITY_TONES = ["from-valley-sky to-valley-bloom", "from-valley-lavender to-brand-soft", "from-valley-sun to-valley-sky", "from-valley-meadow/70 to-valley-sun"];

function CommunityLine({ count }: { count: number }) {
  return <p className="mx-auto mt-[28px] flex w-fit items-center gap-[12px] rounded-full bg-white py-[6px] pl-[6px] pr-[16px] text-[14px] text-valley-muted shadow-[0_0_0_1px_rgb(40_30_60/.07),0_10px_26px_-16px_rgb(70_50_90/.45)] at-most-767:mt-[20px] at-most-767:text-[13px]" data-community-count={count}>
    <span aria-hidden className="flex">
      {COMMUNITY_TONES.map((tone, index) => <span className={`-ml-[8px] size-[26px] rounded-full bg-linear-135 ring-2 ring-white first:ml-0 ${tone}`} key={index} />)}
    </span>
    <span>Join <strong className="font-medium text-valley-ink">{count.toLocaleString("en-US")}+</strong> traders</span>
  </p>;
}

export default async function Home() {
  const community = await getCommunityCount();
  return (
    <div id="top" className="relative min-h-screen overflow-x-clip bg-[#f9f9f7] text-[#111110]">
      <JsonLd data={siteJsonLd()} />
      <JsonLd data={faqJsonLd(LANDING_FAQ)} />
      <LandingHeader>
        <nav aria-label="Main navigation" className="agents-nav">
          <Link aria-label="Oren home" className="flex items-center gap-2.5" href="/">
            <OrenLogo className="h-7 w-7" size={28} />
            <span className="text-[15px] font-semibold tracking-[0.16em]">OREN</span>
          </Link>
          <div className="agents-nav-links">
            <Link className="transition-colors hover:text-[#111110]" href="/app/markets">Markets</Link>
            <Link className="transition-colors hover:text-[#111110]" href="/agents">Agents</Link>
            <Link className="transition-colors hover:text-[#111110]" href="/token">Token</Link>
            <Link className="transition-colors hover:text-[#111110]" href="/roadmap">Roadmap</Link>
            <Link className="transition-colors hover:text-[#111110]" href="/changelog">Changelog</Link>
          </div>
          <div className="agents-nav-right">
            <AgentClientLinks />
            <ButtonLink className="h-10 rounded-full px-4 text-sm font-medium" href="/login" variant="primary">
              Sign in <LaunchArrow />
            </ButtonLink>
          </div>
        </nav>
      </LandingHeader>

      <main>
        <section aria-labelledby="hero-heading" className="mx-auto max-w-[1280px] px-[48px] pb-[72px] pt-[30px] at-most-1023:px-[32px] at-most-767:px-[20px] at-most-767:pb-[48px] at-most-767:pt-[22px]">
          <Link className="group/soon mb-[22px] inline-flex items-center gap-[8px] rounded-full bg-white py-[4px] pl-[4px] pr-[12px] text-[13px] text-[#2b2722] shadow-[0_0_0_1px_rgb(40_30_60/.08),0_8px_20px_-14px_rgb(70_50_90/.45)] transition-shadow hover:shadow-[0_0_0_1px_var(--brand-line),0_10px_24px_-14px_rgb(70_50_90/.5)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--focus) at-most-767:mb-[16px] at-most-767:text-[12px]" href="/autonomous">
            <span className="rounded-full bg-brand-soft px-[8px] py-[2px] text-[11.5px] font-medium text-brand-text">Coming soon</span>
            Autonomous trading. Join the waitlist
            <ArrowUpRightIcon aria-hidden className="text-brand-text transition-transform group-hover/soon:-translate-y-px group-hover/soon:translate-x-px" size={14} strokeWidth={1.8} />
          </Link>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-[48px] gap-y-[22px] pb-[34px] at-most-767:grid-cols-1 at-most-767:pb-[26px]">
            <h1
              className="max-w-[820px] animate-[landing-text-focus_1600ms_cubic-bezier(.2,.65,.3,1)_80ms_backwards] text-[clamp(2.5rem,4.6vw,4.25rem)] font-medium leading-[.98] tracking-[-.06em] text-balance [--focus-blur:14px] motion-reduce:animate-none"
              id="hero-heading"
            >
              Trade tokenized stocks.{" "}<span className="block text-[#69665f]">With an AI agent.</span>
            </h1>
            <div className="w-[330px] pb-[6px] at-most-767:w-auto at-most-767:pb-0">
              <p className="text-[15px] leading-[1.65] tracking-[-.015em] text-pretty text-[#6c6962] at-most-767:text-[14px]">Research a stock, review a trade in your wallet, or let your agent trade within limits you set.</p>
              <div className="mt-[20px] flex flex-wrap items-center gap-[24px] at-most-767:gap-[20px]">
                <ButtonLink className="h-12 rounded-full px-5 text-[14px] font-medium" href="/app" id="launch-oren-cta" variant="primary">
                  Launch Oren <LaunchArrow />
                </ButtonLink>
                <Link className="landing-market-link" href="/app/markets">Explore markets <span aria-hidden><ArrowUpRightIcon size={16} strokeWidth={1.5} color="currentColor" aria-hidden="true" focusable="false" className="inline-block shrink-0 align-middle" /></span></Link>
              </div>
            </div>
          </div>
          <RidgelineHero />
          {community ? <CommunityLine count={community} /> : null}
        </section>
        <AgentChatDemo />
        <ProductFoundations />
        <TradePath />
        <LandingFaqCta />
      </main>
      <LandingFooter />
    </div>
  );
}

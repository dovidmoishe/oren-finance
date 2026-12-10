import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { AgentClientLinks } from "../agents/agent-clients";
import { OrenLogo } from "@/components/brand/oren-logo";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingHeader } from "@/components/landing/landing-header";
import { WaitlistForm } from "@/components/landing/waitlist-form";
import { JsonLd } from "@/components/seo/json-ld";
import { AUTONOMOUS_DESCRIPTION, AUTONOMOUS_TITLE, pageMetadata, withSiteName } from "@/lib/seo";
import { NavAccountButton } from "@/components/landing/nav-account-button";
import { AUTONOMOUS_PATH, autonomousJsonLd } from "./autonomous-content";
import { FaqSection, HowItWorksSection, LimitsSection, ResearchSection, WaitlistCtaSection } from "./autonomous-sections";

export const metadata: Metadata = {
  ...pageMetadata({
    title: AUTONOMOUS_TITLE,
    description: AUTONOMOUS_DESCRIPTION,
    path: AUTONOMOUS_PATH,
    socialTitle: withSiteName(AUTONOMOUS_TITLE),
    socialDescription: AUTONOMOUS_DESCRIPTION,
  }),
  // Confirmation links carry a token in the URL; never pass it on to other sites.
  referrer: "no-referrer",
};

export default async function AutonomousPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const confirmParam = (await searchParams).confirm;
  const confirmToken = typeof confirmParam === "string" && /^[\w.-]{1,200}$/.test(confirmParam) ? confirmParam : undefined;

  return <div id="top" className="relative min-h-screen overflow-x-clip bg-[#f9f9f7] text-[#111110]">
    {Object.entries(autonomousJsonLd()).map(([key, data]) => <JsonLd data={data} key={key} />)}
    <LandingHeader>
      <nav aria-label="Main navigation" className="agents-nav">
        <Link aria-label="Oren home" className="flex items-center gap-2.5" href="/">
          <OrenLogo className="h-7 w-7" size={28} />
          <span className="text-[15px] font-semibold tracking-[0.16em]">OREN</span>
        </Link>
        <div className="agents-nav-links">
          <Link className="transition-colors hover:text-[#111110]" href="/app/markets">Markets</Link>
          <Link className="transition-colors hover:text-[#111110]" href="/agents">Agents</Link>
          <Link aria-current="page" className="transition-colors hover:text-[#111110]" href="/autonomous">Autonomous</Link>
          <Link className="transition-colors hover:text-[#111110]" href="/roadmap">Roadmap</Link>
          <Link className="transition-colors hover:text-[#111110]" href="/changelog">Changelog</Link>
        </div>
        <div className="agents-nav-right">
          <AgentClientLinks />
          <NavAccountButton />
        </div>
      </nav>
    </LandingHeader>

    <main>
      <section aria-labelledby="autonomous-heading" className="mx-auto max-w-[1280px] px-[48px] pt-[24px] at-most-1023:px-[32px] at-most-767:px-[16px]" id="join">
        <div className="autonomous-hero relative isolate overflow-hidden rounded-[28px] bg-[#fbf8f3] px-[24px] pb-[64px] pt-[72px] text-center at-most-767:rounded-[22px] at-most-767:pb-[44px] at-most-767:pt-[48px]">
          <Image alt="" aria-hidden className="pointer-events-none -z-2 object-cover object-[center_58%] at-most-767:object-[80%_center]" fill priority sizes="(max-width: 767px) 220vw, 1184px" src="/landing/autonomous-meadow.webp" />
          <span aria-hidden className="autonomous-veil pointer-events-none absolute inset-0 -z-1" />
          <div className="mx-auto flex max-w-[620px] flex-col items-center">
            <OrenLogo className="size-[60px]!" interactive size={60} />
            <h1 className="mt-[22px] text-[clamp(2.4rem,5vw,4rem)] font-medium leading-[1] tracking-[-.055em] text-balance" id="autonomous-heading">AI trading agent for tokenized stocks<span className="block text-valley-muted">inside limits you set.</span></h1>
            <p className="mt-[20px] max-w-[470px] text-pretty text-[16px] leading-[1.6] text-[#474139] at-most-767:text-[15px]">Oren is an AI terminal for tokenized stocks on Solana. Research a stock first, then your agent trades only inside limits you set. Agent trading on rules is rolling out, with a waitlist.</p>
            <WaitlistForm className="mt-[28px] max-w-[470px] text-left" confirmToken={confirmToken} source="autonomous-page" />
            <p className="mt-[16px] text-[12.5px] text-[#8a8378]">Invites go out in batches, in the order people join.</p>
          </div>
        </div>
      </section>

      <HowItWorksSection />
      <LimitsSection />
      <ResearchSection />
      <WaitlistCtaSection />
      <FaqSection />
    </main>
    <LandingFooter />
  </div>;
}

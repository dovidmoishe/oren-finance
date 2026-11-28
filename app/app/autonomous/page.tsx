import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Check, Clock, PauseCircle, ShieldCheck } from "lucide-react";
import { AgentClientLinks } from "../agents/agent-clients";
import { OrenLogo } from "@/components/brand/oren-logo";
import { ButtonLink } from "@/components/ui";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingHeader } from "@/components/landing/landing-header";
import { LaunchArrow } from "@/components/landing/launch-arrow";
import { WaitlistForm } from "@/components/landing/waitlist-form";
import { stockLogos } from "@/components/landing/stock-logos";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = {
  ...pageMetadata({
    title: "Autonomous trading waitlist",
    description: "Autonomous trading is coming to Oren. Set the rules, and your agent trades only within them. Join the waitlist for early access.",
    path: "/autonomous",
  }),
  // Confirmation links carry a token in the URL; never pass it on to other sites.
  referrer: "no-referrer",
};

const STEPS = [
  {
    title: "Write your rules.",
    copy: "Choose the stock, when to act and how much to spend.",
    Visual: RuleVisual,
  },
  {
    title: "It trades within limits.",
    copy: "Each trade is checked against your per-trade and 24-hour limits before it is signed.",
    Visual: LimitsVisual,
  },
  {
    title: "You stay in charge.",
    copy: "Pause it, change a rule or revoke access anytime. Every trade shows up in Activity.",
    Visual: ControlVisual,
  },
];

const QUESTIONS = [
  { question: "When does it launch?", answer: "Soon. People on the waitlist get invites first, in batches, in the order they joined." },
  { question: "What will you email me?", answer: "A link to confirm your spot, your invite when it is ready, and occasional updates about autonomous trading. Every email has a link to leave the list." },
  { question: "Can the agent trade without limits?", answer: "No. It acts only when your rules match, within the per-trade and 24-hour limits you approve, and you can revoke access anytime." },
  { question: "Can I trade with an agent today?", answer: "Yes. Connect an agent and approve a trading grant, and it can place trades you ask for within your limits." },
];

function RuleVisual() {
  return <div className="w-full max-w-[260px] rounded-[16px] bg-white p-[12px] shadow-[0_0_0_1px_rgb(40_30_60/.08),0_16px_34px_-22px_rgb(70_50_90/.5)]">
    <p className="font-mono text-[9.5px] uppercase tracking-[.1em] text-[#9a9186]">Example rule</p>
    <div className="mt-[8px] grid gap-[6px] text-[12.5px] text-[#2b2722]">
      <span className="flex items-center gap-[7px]"><span className="w-[38px] font-mono text-[10px] uppercase tracking-[.06em] text-brand-text">When</span><Image alt="" className="rounded-full" height={16} src={stockLogos.NVDA} width={16} />NVDA falls 5% in a day</span>
      <span className="flex items-center gap-[7px]"><span className="w-[38px] font-mono text-[10px] uppercase tracking-[.06em] text-brand-text">Do</span>Buy $25</span>
      <span className="flex items-center gap-[7px]"><span className="w-[38px] font-mono text-[10px] uppercase tracking-[.06em] text-brand-text">Cap</span>$50 a day</span>
    </div>
  </div>;
}

function LimitsVisual() {
  return <div className="flex flex-wrap justify-center gap-[6px]">
    {["Rule matched", "Per trade", "24 hours", "Grant active"].map((label) => <span className="inline-flex items-center gap-[4px] rounded-full border border-brand-line bg-brand-soft px-[9px] py-[4px] text-[12px] font-medium text-brand-text" key={label}><Check aria-hidden size={12} strokeWidth={2.6} />{label}</span>)}
  </div>;
}

function ControlVisual() {
  return <div className="flex w-full max-w-[240px] items-center justify-between rounded-[16px] bg-white px-[14px] py-[12px] shadow-[0_0_0_1px_rgb(40_30_60/.08),0_16px_34px_-22px_rgb(70_50_90/.5)]">
    <span className="flex items-center gap-[8px] text-[13px] text-[#2b2722]"><PauseCircle aria-hidden className="text-brand-text" size={17} strokeWidth={1.8} />Agent running</span>
    <span aria-hidden className="relative h-[20px] w-[34px] rounded-full bg-brand"><span className="absolute left-[16px] top-[2px] size-[16px] rounded-full bg-white shadow-[0_1px_3px_rgb(40_30_60/.3)]" /></span>
  </div>;
}

export default async function AutonomousPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const confirmParam = (await searchParams).confirm;
  const confirmToken = typeof confirmParam === "string" && /^[\w.-]{1,200}$/.test(confirmParam) ? confirmParam : undefined;

  return <div id="top" className="relative min-h-screen overflow-x-clip bg-[#f9f9f7] text-[#111110]">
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
          <ButtonLink className="h-10 rounded-full px-4 text-sm font-medium" href="/login" variant="primary">Sign in <LaunchArrow /></ButtonLink>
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
            <span className="mt-[18px] inline-flex items-center gap-[6px] rounded-full border border-brand-line bg-brand-soft px-[11px] py-[4px] text-[12.5px] font-medium text-brand-text"><Clock aria-hidden size={13} strokeWidth={2} />Coming soon</span>
            <h1 className="mt-[18px] text-[clamp(2.4rem,5vw,4rem)] font-medium leading-[1] tracking-[-.055em] text-balance" id="autonomous-heading">Set the rules.<span className="block text-valley-muted">Your agent trades.</span></h1>
            <p className="mt-[20px] max-w-[470px] text-pretty text-[16px] leading-[1.6] text-[#474139] at-most-767:text-[15px]">Autonomous trading is coming to Oren. Tell your agent when to buy and how much. It watches the market and acts only when your rules match.</p>
            <WaitlistForm className="mt-[28px] max-w-[470px] text-left" confirmToken={confirmToken} source="autonomous-page" />
            <p className="mt-[16px] text-[12.5px] text-[#8a8378]">Invites go out in batches, in the order people join.</p>
          </div>
        </div>
      </section>

      <section aria-labelledby="autonomous-how" className="mx-auto max-w-[1280px] px-[48px] pb-[100px] pt-[88px] at-most-1023:px-[32px] at-most-767:px-[20px] at-most-767:pb-[64px] at-most-767:pt-[56px]">
        <p className="mb-[16px] font-mono text-[10px] uppercase tracking-[.1em] text-[#969083]">How it will work</p>
        <h2 className="text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.15] tracking-[-.045em]" id="autonomous-how">Your rules decide.<br /><span className="text-[#8a867e]">Your limits still apply.</span></h2>
        <ol className="mt-[40px] grid grid-cols-3 gap-[16px] at-most-1023:grid-cols-1">
          {STEPS.map(({ title, copy, Visual }, index) => <li className="desk-tile flex flex-col overflow-hidden rounded-[24px] bg-[#fdfcfa]" key={title}>
            <div className="grid h-[190px] place-items-center bg-[radial-gradient(ellipse_at_50%_60%,rgb(233_228_251/.8),rgb(253_252_250/0)_70%)] px-[24px]"><Visual /></div>
            <div className="px-[26px] pb-[26px] pt-[6px]">
              <span className="font-mono text-[10px] tracking-[.06em] text-[#9a9186]">{String(index + 1).padStart(2, "0")}</span>
              <h3 className="mt-[4px] text-[18px] font-medium tracking-[-.03em]">{title}</h3>
              <p className="mt-[6px] text-pretty text-[14px] leading-[1.6] text-valley-muted">{copy}</p>
            </div>
          </li>)}
        </ol>

        <div className="mt-[16px] flex flex-wrap items-center justify-between gap-[16px] rounded-[24px] bg-[#fdfcfa] px-[26px] py-[20px] shadow-[0_0_0_1px_rgb(40_30_60/.07)]">
          <p className="flex items-center gap-[10px] text-[14.5px] text-[#2b2722]"><ShieldCheck aria-hidden className="shrink-0 text-brand-text" size={18} strokeWidth={1.8} />Want an agent today? It can already trade what you ask, within your limits.</p>
          <Link className="inline-flex min-h-[40px] items-center gap-[6px] text-[13.5px] font-medium text-brand-text underline-offset-4 hover:underline" href="/agents">Connect an agent <LaunchArrow /></Link>
        </div>
      </section>

      <section aria-labelledby="autonomous-faq" className="mx-auto grid max-w-[1280px] grid-cols-[.8fr_1.4fr] gap-[80px] px-[48px] pb-[110px] at-most-1023:gap-[40px] at-most-1023:px-[32px] at-most-767:grid-cols-1 at-most-767:px-[20px] at-most-767:pb-[70px]">
        <h2 className="text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.15] tracking-[-.045em]" id="autonomous-faq">Good to know.</h2>
        <dl className="grid gap-[8px]">
          {QUESTIONS.map((item) => <div className="rounded-[20px] bg-[#fdfcfa] px-[22px] py-[18px] shadow-[0_0_0_1px_rgb(40_30_60/.06)]" key={item.question}>
            <dt className="text-[16px] tracking-[-.02em] text-valley-ink">{item.question}</dt>
            <dd className="mt-[6px] text-pretty text-[14px] leading-[1.7] text-valley-muted">{item.answer}</dd>
          </div>)}
        </dl>
      </section>
    </main>
    <LandingFooter />
  </div>;
}

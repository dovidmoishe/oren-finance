import Link from "next/link";
import { Check, ShieldCheck } from "lucide-react";
import { LaunchArrow } from "@/components/landing/launch-arrow";
import { LIMITS, QUESTIONS, STOCK_LINKS } from "./autonomous-content";
import { LimitsVisual, ResearchVisual, RuleVisual } from "./autonomous-visuals";

const STEPS = [
  {
    title: "Research the stock.",
    copy: "Read a stock's research on Oren, or ask your agent to read it for you.",
    Visual: ResearchVisual,
  },
  {
    title: "Write your rules.",
    copy: "Choose the stock, when to act and how much to spend.",
    Visual: RuleVisual,
  },
  {
    title: "It trades within limits.",
    copy: "Each trade is checked against your limits before it is signed. Every trade shows up in Activity.",
    Visual: LimitsVisual,
  },
];

const sectionClass = "mx-auto max-w-[1280px] px-[48px] at-most-1023:px-[32px] at-most-767:px-[20px]";
const eyebrowClass = "mb-[16px] font-mono text-[10px] uppercase tracking-[.1em] text-[#969083]";
const headingClass = "text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.15] tracking-[-.045em]";
const tileClass = "rounded-[20px] bg-[#fdfcfa] px-[22px] py-[18px] shadow-[0_0_0_1px_rgb(40_30_60/.06)]";
const bodyClass = "text-pretty text-[14px] leading-[1.7] text-valley-muted";
const linkClass = "font-medium text-brand-text underline-offset-4 hover:underline";

export function HowItWorksSection() {
  return <section aria-labelledby="autonomous-how" className={`${sectionClass} pb-[100px] pt-[88px] at-most-767:pb-[64px] at-most-767:pt-[56px]`}>
    <p className={eyebrowClass}>What the agent does</p>
    <h2 className={headingClass} id="autonomous-how">Research first.<br /><span className="text-[#8a867e]">Then it acts on your rules.</span></h2>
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
  </section>;
}

export function LimitsSection() {
  return <section aria-labelledby="autonomous-limits" className={`${sectionClass} pb-[100px] at-most-767:pb-[64px]`}>
    <p className={eyebrowClass}>The limits you set</p>
    <h2 className={headingClass} id="autonomous-limits">Your limits are checked<br /><span className="text-[#8a867e]">before every trade.</span></h2>
    <p className={`mt-[16px] max-w-[560px] ${bodyClass}`}>An agent trades through a trading grant you approve with your wallet. Oren checks the grant on its server right before each trade is signed. A trade that breaks a limit is refused.</p>
    <ul className="mt-[32px] grid grid-cols-3 gap-[8px] at-most-1023:grid-cols-2 at-most-640:grid-cols-1">
      {LIMITS.map((limit) => <li className={tileClass} key={limit.title}>
        <h3 className="flex items-center gap-[8px] text-[16px] tracking-[-.02em] text-valley-ink"><Check aria-hidden className="shrink-0 text-brand-text" size={15} strokeWidth={2} />{limit.title}</h3>
        <p className={`mt-[6px] ${bodyClass}`}>{limit.copy}</p>
      </li>)}
    </ul>
  </section>;
}

export function ResearchSection() {
  return <section aria-labelledby="autonomous-research" className={`${sectionClass} grid grid-cols-2 gap-[16px] pb-[100px] at-most-1023:grid-cols-1 at-most-767:pb-[64px]`}>
    <div className={`${tileClass} px-[26px] py-[26px]`}>
      <p className={eyebrowClass}>AI stock research</p>
      <h2 className="text-[24px] font-medium leading-[1.2] tracking-[-.04em]" id="autonomous-research">Start with the research.</h2>
      <p className={`mt-[10px] ${bodyClass}`}>
        Before any rule runs, look at what you are buying. <Link className={linkClass} href="/app/markets">Markets</Link> lists the tokenized stocks Oren covers. Each stock page, such as {STOCK_LINKS.map((stock, index) => <span key={stock.href}>{index > 0 ? " or " : ""}<Link className={linkClass} href={stock.href}>{stock.label}</Link></span>)}, shows its research and which token you would get. New to them? Read <Link className={linkClass} href="/blog/what-are-tokenized-stocks">what tokenized stocks are</Link>, or browse the <Link className={linkClass} href="/blog">blog</Link>.
      </p>
    </div>
    <div className={`${tileClass} px-[26px] py-[26px]`}>
      <p className={eyebrowClass}>Claude and other agents</p>
      <h2 className="text-[24px] font-medium leading-[1.2] tracking-[-.04em]">Use the AI app you already have.</h2>
      <p className={`mt-[10px] ${bodyClass}`}>Connect Claude, Cursor, Codex or Grok Bot to Oren. Your agent can read stock research and your portfolio, and with a trading grant it can already place trades you ask for, inside your limits. New to this? Read <Link className={linkClass} href="/blog/what-is-an-ai-trading-agent">what an AI trading agent is</Link> and how limits keep it in check.</p>
      <Link className="mt-[14px] inline-flex min-h-[40px] items-center gap-[6px] text-[13.5px] font-medium text-brand-text underline-offset-4 hover:underline" href="/agents">Connect an agent <LaunchArrow /></Link>
    </div>
  </section>;
}

export function WaitlistCtaSection() {
  return <section aria-labelledby="autonomous-cta" className={`${sectionClass} pb-[100px] at-most-767:pb-[64px]`}>
    <div className="flex flex-col items-center rounded-[28px] bg-[#fdfcfa] px-[24px] py-[56px] text-center shadow-[0_0_0_1px_rgb(40_30_60/.07)] at-most-767:py-[44px]">
      <h2 className={`${headingClass} text-balance`} id="autonomous-cta">Agent trading on rules is rolling out.</h2>
      <p className={`mt-[12px] max-w-[460px] ${bodyClass}`}>Join the waitlist and we will email you when your invite is ready. Invites go out in batches, in the order people join.</p>
      <a className="mt-[22px] inline-flex min-h-[44px] items-center gap-[6px] rounded-full bg-valley-ink px-[20px] text-[14px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" href="#join">Join the waitlist <LaunchArrow /></a>
      <p className="mt-[28px] flex max-w-[560px] items-start gap-[10px] text-left text-[12.5px] leading-[1.6] text-[#8a8378]"><ShieldCheck aria-hidden className="mt-[2px] shrink-0 text-brand-text" size={16} strokeWidth={1.5} />Trading tokenized stocks carries risk, and you can lose money. An agent follows your rules, not a forecast, and nothing here is investment advice. Tokenized stocks are not available everywhere, so check that you are allowed to hold them in your country.</p>
    </div>
  </section>;
}

export function FaqSection() {
  return <section aria-labelledby="autonomous-faq" className={`${sectionClass} grid grid-cols-[.8fr_1.4fr] gap-[80px] pb-[110px] at-most-1023:gap-[40px] at-most-767:grid-cols-1 at-most-767:pb-[70px]`}>
    <h2 className={headingClass} id="autonomous-faq">Good to know.</h2>
    <dl className="grid gap-[8px]">
      {QUESTIONS.map((item) => <div className={tileClass} key={item.question}>
        <dt className="text-[16px] tracking-[-.02em] text-valley-ink">{item.question}</dt>
        <dd className={`mt-[6px] ${bodyClass}`}>{item.answer}</dd>
      </div>)}
    </dl>
  </section>;
}

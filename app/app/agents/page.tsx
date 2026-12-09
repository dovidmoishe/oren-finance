import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  BriefcaseBusiness,
  ChevronDown,
  Gauge,
  KeyRound,
  Power,
  Search,
  ShieldCheck,
} from 'lucide-react';

import { OrenLogo } from '@/components/brand/oren-logo';
import { LandingFooter } from '@/components/landing/landing-footer';
import { PageFaq } from '@/components/landing/page-faq';
import { PageSection, panelClass, textLinkClass } from '@/components/landing/page-section';
import { SiteNav } from '@/components/landing/site-nav';
import { ButtonLink } from '@/components/ui';
import { AGENTS_DESCRIPTION, AGENTS_TITLE, NVIDIA_GUIDE_PATH, pageMetadata, withSiteName } from '@/lib/seo';
import { AgentLogo } from './agent-clients';
import { AGENT_CLIENTS } from './agent-client-data';
import { AgentConversationDemo } from './agent-conversation-demo';
import { AgentSetup } from './agent-setup';

// The social image comes from this segment's opengraph-image.png.
export const metadata: Metadata = pageMetadata({
  title: AGENTS_TITLE,
  description: AGENTS_DESCRIPTION,
  path: '/agents',
  image: 'segment',
  socialTitle: withSiteName(AGENTS_TITLE),
  socialDescription: AGENTS_DESCRIPTION,
});

const STEPS = [
  { title: 'Sign in', body: 'Email sign-in. Your wallet is ready.', href: '/app' },
  { title: 'Add USDC', body: 'Your agent only uses what’s in it.' },
  { title: 'Set limits', body: 'Per trade and per day, signed by you.', href: '/settings/mcp' },
  { title: 'Add Oren', body: 'Pick your app. About a minute.', href: '#setup' },
  { title: 'Ask it to trade', body: 'Over your limit, you review it.' },
];

const SAFEGUARDS = [
  { title: 'Signed limits', body: 'Rechecked before every trade.', icon: ShieldCheck },
  { title: 'Spending caps', body: 'Per trade and per 24 hours.', icon: Gauge },
  { title: 'Two approvals', body: 'Every chat trade needs both.', icon: KeyRound },
  { title: 'Off in one click', body: 'Revoke anytime. It stops.', icon: Power },
];

const FAQ = [
  { question: 'Do I give my agent a key or password?', answer: 'No. Your app opens Oren’s sign-in page, you sign in with your email and approve what it can do. Oren never asks for your seed phrase or private key.' },
  { question: 'What can my agent do without limits set?', answer: 'It can read your portfolio, look up stocks and prepare buys or sells. You review and confirm each one in Oren before anything is sent.' },
  { question: 'Can it trade more than my limit?', answer: 'No. Trades above your per-trade or daily limit wait for you to review in Oren instead.' },
  { question: 'Which stocks can it trade?', answer: 'Any tokenized stock you can trade in Oren, buying or selling against USDC.' },
  { question: 'How do I disconnect?', answer: 'Open Agent connections and revoke the app. You can also turn off chat trading there.' },
];

const USE_CASES = [
  { label: 'Research', icon: Search, prompt: 'What’s happening with NVIDIA?' },
  { label: 'Portfolio', icon: BriefcaseBusiness, prompt: 'How is my portfolio doing?' },
  { label: 'Trade', icon: ArrowRight, prompt: 'Buy $5 of NVIDIA.' },
];

const iconChipClass = 'grid size-[36px] place-items-center rounded-full bg-brand-soft text-brand ring-1 ring-brand-line';
const pillClass = 'flex items-center justify-center gap-[7px] rounded-full bg-white/90 px-[10px] py-[9px] text-[12.5px] text-paper-800 shadow-ring backdrop-blur-sm at-most-767:gap-[5px] at-most-767:px-[6px] at-most-767:text-[11px]';

/** Apps on the left, Oren in the middle, what it can do on the right, on the Garden painting. */
function ConnectionArt() {
  return <div aria-label="Claude, Cursor, Codex and Grok Bot connect through Oren to research, portfolio and trades" className="relative isolate grid min-h-[380px] grid-cols-3 items-center gap-[18px] overflow-hidden rounded-[28px] bg-valley-sky px-[28px] py-[44px] at-most-767:min-h-[320px] at-most-767:gap-[8px] at-most-767:rounded-[22px] at-most-767:px-[12px]" role="img">
    <Image alt="" className="-z-2 object-cover object-[74%_65%]" fill sizes="(max-width: 900px) 100vw, 640px" src="/agents-coastal-garden-hero.webp" />
    <span aria-hidden className="pointer-events-none absolute inset-0 -z-1 bg-valley-mist/45" />
    <span aria-hidden className="absolute left-[14%] right-[14%] top-1/2 -z-1 border-t border-dashed border-paper-600/40" />
    <div className="grid gap-[8px]">
      {AGENT_CLIENTS.map(client => <span className={pillClass} key={client.id}><AgentLogo src={client.logo} />{client.label}</span>)}
    </div>
    <div className="flex flex-col items-center gap-[8px] rounded-[22px] bg-white px-[8px] py-[26px] shadow-lift">
      <OrenLogo size={44} />
      <strong className="text-[16px] font-medium">Oren</strong>
    </div>
    <div className="grid gap-[8px]">
      {['Research', 'Portfolio', 'Trades'].map(tool => <span className={pillClass} key={tool}>{tool}</span>)}
    </div>
  </div>;
}

export default function AgentsPage() {
  return <div className="relative min-h-screen overflow-x-clip bg-paper-50 text-valley-ink" id="top">
    <SiteNav current="/agents" />

    <main className="mx-auto max-w-[1280px] px-[48px] at-most-1023:px-[32px] at-most-767:px-[16px]">
      <section aria-labelledby="hero-title" className="pb-[56px] pt-[30px] at-most-767:pb-[40px] at-most-767:pt-[22px]">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-[48px] gap-y-[22px] pb-[34px] at-most-767:grid-cols-1 at-most-767:pb-[26px]">
          <div>
            <h1 className="max-w-[820px] text-balance text-[clamp(2.5rem,4.6vw,4.25rem)] font-medium leading-[.98] tracking-[-.06em]" id="hero-title">Your next trade.<span className="block text-paper-600">Starts with a conversation.</span></h1>
          </div>
          <div className="w-[340px] pb-[6px] at-most-767:w-auto at-most-767:pb-0">
            <p className="text-pretty text-[15px] leading-[1.65] tracking-[-.015em] text-paper-600 at-most-767:text-[14px]">Research, check your portfolio and trade from the AI app you already use. Inside limits you set.</p>
            <div className="mt-[20px] flex flex-wrap items-center gap-[22px]">
              <ButtonLink href="#setup" size="xl" variant="primary">Connect your agent <ArrowRight aria-hidden size={16} strokeWidth={1.5} /></ButtonLink>
              <Link className="inline-flex min-h-[44px] items-center gap-[6px] text-[13px] font-medium text-paper-800 underline-offset-4 hover:underline focus-visible:rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus" href="#how">See how it works <ChevronDown aria-hidden size={15} strokeWidth={1.6} /></Link>
            </div>
          </div>
        </div>

        {/* The Garden painting is the Agents page's scene. The chat sits on its quiet lower mist. */}
        <div className="relative isolate overflow-hidden rounded-[28px] bg-valley-sky px-[32px] pb-[40px] pt-[120px] at-most-767:rounded-[22px] at-most-767:px-[10px] at-most-767:pb-[10px] at-most-767:pt-[72px]">
          <Image alt="" className="-z-2 object-cover object-[70%_40%]" fill priority sizes="(max-width: 1280px) 100vw, 1184px" src="/agents-coastal-garden-hero.webp" />
          <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 -z-1 h-3/4 bg-linear-to-t from-valley-mist/90 to-transparent" />
          <h2 className="sr-only" id="ask-title">See a conversation become a trade</h2>
          <AgentConversationDemo />
        </div>

        <div className="mt-[28px] flex flex-wrap items-center justify-center gap-x-[22px] gap-y-[12px]">
          <ul className="flex flex-wrap justify-center gap-[8px]">
            {AGENT_CLIENTS.map(client => <li key={client.id}><Link className="inline-flex min-h-[36px] items-center gap-[8px] rounded-full bg-white px-[14px] text-[13.5px] text-paper-800 shadow-ring transition-shadow hover:shadow-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" href={`#${client.id}`}><AgentLogo src={client.logo} />{client.label}</Link></li>)}
          </ul>
        </div>
      </section>

      <section aria-labelledby="connection-heading" className="grid scroll-mt-[96px] grid-cols-[.8fr_1.2fr] items-center gap-[64px] border-t border-valley-line py-[72px] at-most-900:grid-cols-1 at-most-900:gap-[32px] at-most-767:py-[48px]" id="connection">
        <div>
          <h2 className="text-balance text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.08] tracking-[-.05em]" id="connection-heading">Keep the conversation.<span className="block text-paper-600">Add the ability to act.</span></h2>
          <p className="mt-[16px] max-w-[340px] text-pretty text-[15px] leading-[1.6] text-valley-muted">Ask in your own words. Oren handles the rest.</p>
          <Link className={`${textLinkClass} mt-[14px]`} href="#setup">Find your app <ArrowRight aria-hidden size={14} /></Link>
        </div>
        <ConnectionArt />
      </section>

      <PageSection id="setup" title={<>Choose your app.<span className="block text-paper-600">We’ll meet you there.</span></>}>
        <AgentSetup />
        <p className="mt-[20px] text-center"><Link className={textLinkClass} href={NVIDIA_GUIDE_PATH}>See how to review a Nvidia trade <ArrowRight aria-hidden size={14} /></Link></p>
      </PageSection>

      <PageSection id="use" title={<>Less switching tabs.<span className="block text-paper-600">More moving forward.</span></>}>
        <div className="grid grid-cols-3 gap-[16px] at-most-900:grid-cols-1">
          {USE_CASES.map(({ label, icon: Icon, prompt }) => <Link className={`${panelClass} group flex min-h-[200px] flex-col justify-between p-[24px] transition-shadow hover:shadow-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus`} href="#setup" key={label}>
            <span className="flex items-center justify-between"><span className={iconChipClass}><Icon aria-hidden size={16} strokeWidth={1.75} /></span><ArrowUpRight aria-hidden className="text-paper-400 transition-[color,transform] group-hover:-translate-y-px group-hover:translate-x-px group-hover:text-brand-text" size={16} /></span>
            <span className="ml-auto w-fit max-w-[90%] rounded-[18px] rounded-br-[5px] bg-valley-ink px-[16px] py-[11px] text-[16px] leading-[1.45] tracking-[-.02em] text-white">{prompt}</span>
          </Link>)}
        </div>
      </PageSection>

      <PageSection aside={<ButtonLink href="#setup" size="md" variant="secondary">Get connected <ArrowRight aria-hidden size={15} strokeWidth={1.5} /></ButtonLink>} id="how" title={<>A few steps.<span className="block text-paper-600">Then you’re connected.</span></>}>
        <ol className="grid grid-cols-5 gap-[12px] at-most-1023:grid-cols-3 at-most-640:grid-cols-1">
          {STEPS.map((step, index) => {
            const body = <>
              <span className="font-mono text-[11px] tabular-nums text-brand-text">{String(index + 1).padStart(2, '0')}</span>
              <span className="mt-[28px] block text-[16px] font-medium tracking-[-.02em] at-most-640:mt-[14px]">{step.title}</span>
              <span className="mt-[4px] block text-[13.5px] leading-[1.5] text-valley-muted">{step.body}</span>
            </>;
            const card = `${panelClass} block h-full p-[20px]`;
            return <li key={step.title}>{step.href ? <Link className={`${card} transition-shadow hover:shadow-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus`} href={step.href}>{body}</Link> : <div className={card}>{body}</div>}</li>;
          })}
        </ol>
      </PageSection>

      <PageSection aside={<Link className={textLinkClass} href="/settings/mcp">Manage connections <ArrowUpRight aria-hidden size={14} /></Link>} id="safeguards" title={<>More capability.<span className="block text-paper-600">The same control.</span></>}>
        <div className="grid grid-cols-4 gap-[12px] at-most-1023:grid-cols-2 at-most-480:grid-cols-1">
          {SAFEGUARDS.map(({ title, body, icon: Icon }) => <article className={`${panelClass} p-[20px]`} key={title}>
            <span className={iconChipClass}><Icon aria-hidden size={17} strokeWidth={1.75} /></span>
            <h3 className="mt-[28px] text-[16px] font-medium tracking-[-.02em]">{title}</h3>
            <p className="mt-[4px] text-[13.5px] leading-[1.5] text-valley-muted">{body}</p>
          </article>)}
        </div>
      </PageSection>

      <PageFaq id="faq" questions={FAQ} title="A little more clarity." />

      <section aria-labelledby="agents-cta-heading" className="mb-[96px] mt-[24px] flex flex-col items-center rounded-[28px] bg-white px-[24px] py-[64px] text-center shadow-ring at-most-767:mb-[64px] at-most-767:py-[48px]">
        <OrenLogo size={52} />
        <h2 className="mt-[20px] text-balance text-[clamp(2rem,4vw,3.25rem)] font-medium leading-[1] tracking-[-.055em]" id="agents-cta-heading">A familiar app.<span className="block text-paper-600">A new way to invest.</span></h2>
        <div className="mt-[28px]"><ButtonLink href="#setup" size="xl" variant="primary">Connect your agent <ArrowRight aria-hidden size={16} strokeWidth={1.5} /></ButtonLink></div>
      </section>
    </main>
    <LandingFooter />
  </div>;
}

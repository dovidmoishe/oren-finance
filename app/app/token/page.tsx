import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { OrenLogo } from "@/components/brand/oren-logo";
import { LandingFooter } from "@/components/landing/landing-footer";
import { PageFaq } from "@/components/landing/page-faq";
import { PageSection, badgeClass, panelClass, textLinkClass } from "@/components/landing/page-section";
import { PaintedCta } from "@/components/landing/painted-cta";
import { SiteNav } from "@/components/landing/site-nav";
import { ButtonLink } from "@/components/ui";
import { TOKEN_DESCRIPTION, TOKEN_TITLE, pageMetadata, withSiteName } from "@/lib/seo";
import { TokenArt } from "./token-art";
import { TokenAddress } from "./token-address";

/** What $OREN does, from the membership copy already on this page. Benefits are not available yet. */
export const TOKEN_UTILITY =
  "Holding $OREN will determine access to platform features and usage allowances, and those benefits are not available yet.";

export const metadata: Metadata = pageMetadata({
  title: TOKEN_TITLE,
  description: TOKEN_DESCRIPTION,
  path: "/token",
  socialTitle: withSiteName(TOKEN_TITLE),
  socialDescription: TOKEN_DESCRIPTION,
});

const UTILITIES = [
  { kind: "access", title: "Hold to unlock.", body: "Membership built around holding $OREN, without spending it on access or paying an extra subscription." },
  { kind: "benefits", title: "More from Oren.", body: "Membership tiers will offer features and usage allowances. Benefits and holding requirements will be published before launch." },
  { kind: "burn", title: "Support what’s next.", body: "Creator fees from $OREN trading already help fund Oren’s API and infrastructure." },
] as const;

const QUESTIONS = [
  { question: "What is $OREN for?", answer: "We are building holding-based membership tiers. Your $OREN holdings will determine access to platform features and usage allowances. We will publish the benefits and holding requirements before access goes live." },
  { question: "Are holder benefits available now?", answer: "Holder access and membership tiers are in development. Holding $OREN does not unlock these benefits yet. We will publish the features, usage allowances and holding requirements before activation." },
  { question: "Will I hold tokens or spend them?", answer: "Membership is being built around holding $OREN, without spending your tokens on access or paying an extra subscription. Trading and network fees are separate. Creator fees from $OREN trading already help fund Oren’s API and infrastructure costs." },
  { question: "Is $OREN the same as the stocks in Oren?", answer: "$OREN is Oren’s own token on Solana. It is separate from the tokenized stocks you research and trade in the app. The address above identifies $OREN; each supported stock has its own token details in Markets." },
  { question: "How can I follow delivery?", answer: "We are shipping product updates and building holder access. This page will carry membership benefits, holding requirements and rollout updates as each part goes live." },
];

export default function TokenPage() {
  return <div className="relative min-h-screen overflow-x-clip bg-paper-50 text-valley-ink" id="top">
    <SiteNav current="/token" />

    <main className="mx-auto max-w-[1280px] px-[48px] at-most-1023:px-[32px] at-most-767:px-[16px]">
      <section aria-labelledby="token-heading" className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-[56px] gap-y-[32px] pb-[72px] pt-[30px] at-most-900:grid-cols-1 at-most-767:pb-[48px] at-most-767:pt-[22px]">
        <div>
          <h1 className="text-balance text-[clamp(2.5rem,4.6vw,4.25rem)] font-medium leading-[.98] tracking-[-.06em]" id="token-heading">A product that grows.<span className="block text-paper-600">A token with a role.</span></h1>
          <p className="mt-[20px] max-w-[440px] text-pretty text-[15px] leading-[1.65] tracking-[-.015em] text-paper-600 at-most-767:text-[14px]">$OREN is the Solana token for Oren, an AI terminal for tokenized stocks. We are building membership access and holder benefits around the product. <a className="text-brand-text underline underline-offset-4 hover:text-valley-ink" href="https://www.coingecko.com/en/coins/oren">View $OREN on CoinGecko</a>.</p>
          <p className="mt-[12px] max-w-[440px] text-pretty text-[15px] leading-[1.65] tracking-[-.015em] text-paper-600 at-most-767:text-[14px]">{TOKEN_UTILITY}</p>
          <TokenAddress />
        </div>

        {/* The Valley painting is the token page's scene; the mascot coin sits on its quiet sky. */}
        <div aria-hidden className="relative isolate grid aspect-[5/4] place-items-center overflow-hidden rounded-[28px] bg-valley-sky at-most-900:aspect-[16/10] at-most-767:rounded-[22px]">
          <Image alt="" className="-z-1 object-cover object-[62%_55%]" fill priority sizes="(max-width: 900px) 100vw, 600px" src="/oren-editorial-landscape-hero.webp" />
          <div className="grid size-[200px] rotate-[-12deg] place-items-center rounded-full bg-linear-135 from-white via-paper-50 to-paper-200 shadow-[6px_8px_0_var(--paper-300),0_24px_40px_-12px_rgb(70_50_90/.35),inset_0_0_0_9px_rgb(255_255_255/.7),inset_0_0_0_10px_var(--paper-300)] at-most-767:size-[150px]">
            <div className="rotate-12 drop-shadow-[0_12px_12px_rgb(115_100_142/.15)] at-most-767:scale-[.8]"><OrenLogo size={140} /></div>
          </div>
          <span className="absolute bottom-[18px] left-1/2 flex -translate-x-1/2 items-center gap-[12px] whitespace-nowrap rounded-full bg-white/75 px-[14px] py-[6px] text-[13px] font-medium backdrop-blur-sm">$OREN<span className="border-l border-paper-300 pl-[12px] font-normal text-paper-600">on Solana</span></span>
        </div>
      </section>

      <PageSection aside={<span className={badgeClass}>In development</span>} id="utility" title={<>Utility starts with use.<span className="block text-paper-600">Holding comes first.</span></>}>
        <div className="grid grid-cols-3 gap-[16px] at-most-900:grid-cols-1">
          {UTILITIES.map((item) => <article className={`${panelClass} group p-[24px] transition-shadow hover:shadow-soft`} key={item.kind}>
            <div className="overflow-hidden rounded-[18px] bg-paper-100"><TokenArt kind={item.kind} /></div>
            <h3 className="mt-[22px] text-[17px] font-medium tracking-[-.02em]">{item.title}</h3>
            <p className="mt-[8px] text-pretty text-[14px] leading-[1.65] text-valley-muted">{item.body}</p>
          </article>)}
        </div>
      </PageSection>

      <PageSection aside={<Link className={`${textLinkClass} mt-[10px]`} href="/roadmap">See the roadmap <ArrowUpRight aria-hidden size={14} /></Link>} id="rollout" title={<>What we are building.<span className="block text-paper-600">Next on the list.</span></>}>
        <ol className={`${panelClass} divide-y divide-valley-line`}>
          <li className="flex items-center justify-between gap-[20px] px-[24px] py-[20px] at-most-600:flex-col at-most-600:items-start at-most-600:gap-[10px]">
            <div className="flex items-center gap-[14px]"><span className="font-mono text-[11px] text-brand-text">01</span><h3 className="text-[15.5px] font-medium tracking-[-.02em]">Membership tiers &amp; benefits</h3></div>
            <span className={badgeClass}>In development</span>
          </li>
        </ol>
      </PageSection>

      <PageFaq id="token-faq" questions={QUESTIONS} title="A little more clarity." />

      <PaintedCta body="Research, trade, or bring your agent." id="token-cta" painting="/oren-editorial-landscape-hero.webp" position="60% 45%" title={<>It starts with<br />a useful product.</>}>
        <ButtonLink href="/app" size="xl" variant="primary">Launch Oren <ArrowRight aria-hidden size={16} strokeWidth={1.5} /></ButtonLink>
      </PaintedCta>
    </main>
    <LandingFooter />
  </div>;
}

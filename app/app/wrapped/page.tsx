import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { WrappedCard } from "@/components/wrapped/wrapped-card";
import { WrappedNav } from "@/components/wrapped/wrapped-nav";
import { fetchFeatured } from "@/lib/wrapped-server";
import { wrappedPath } from "@/lib/wrapped";
import { ChunkLoadRecovery } from "@/components/chunk-load-recovery";
import { LandingFooter } from "@/components/landing/landing-footer";
import { WrappedExperience } from "@/components/wrapped/wrapped-experience";
import { PersonalizedIntl } from "@/i18n/personalized-intl";
import { pageMetadata } from "@/lib/seo";
import { AppProviders } from "../providers";

export const metadata: Metadata = pageMetadata({
  title: "Oren Wrapped 2026",
  description: "Connect your wallet and Oren plays back your 2026 in stocks or crypto: your trades, your number one, your best call and the kind of trader you are, set to an original track.",
  path: "/wrapped",
  socialTitle: "Oren Wrapped 2026: your year in trading",
  socialDescription: "Your trades, your number one, your best call and the kind of trader you are. Stocks or crypto, set to music.",
  image: { url: "/wrapped/og", width: 1200, height: 630, alt: "Oren Wrapped: your year in trading, wrapped." },
});

/** Example share images, in the order the story plays them. Profit scenes stay out: no return figures in marketing. */
const GALLERY = [
  { src: "intro", alt: "2026, your year in stocks" },
  { src: "trades", alt: "128 trades this year" },
  { src: "top", alt: "Number one: NVIDIA" },
  { src: "month", alt: "Busiest month: April" },
  { src: "fees", alt: "1.84 SOL in network fees" },
  { src: "rank", alt: "Top 8% of Oren traders by number of trades" },
  { src: "persona", alt: "Trader type: Swing Trader" },
  { src: "card", alt: "The Wrapped card" },
];

const QUESTIONS = [
  { question: "Is this investment advice?", answer: "No. Wrapped looks back at how you traded. It doesn't tell you what to buy, and past results don't say anything about what comes next." },
  { question: "Who sees my profit and dollar figures?", answer: "Only you. Your card shows counts and your trader type. Profit, losses and amounts stay private unless you choose to share a scene that has them." },
  { question: "How is profit worked out?", answer: "By average cost, the way most wallet trackers do it: each buy updates what you paid on average, each sell counts against that, and what you still hold is valued at today's price. Trades Oren can't price in dollars are left out, and Oren tells you when that happens." },
  { question: "What does Oren read?", answer: "The public transaction history of the wallet you connect, from January 1. Nothing is signed or sent." },
];

export default async function WrappedPage() {
  const featured = await fetchFeatured();
  return (
    <PersonalizedIntl>
      <ChunkLoadRecovery />
      <div className="relative min-h-screen overflow-x-clip bg-[#f9f9f7] text-[#111110]" id="top">
        <WrappedNav />
        <main>
          <section aria-labelledby="wrapped-heading" className="mx-auto max-w-[1280px] px-[48px] at-most-1023:px-[32px] at-most-767:px-[16px]">
            <AppProviders bare>
              <WrappedExperience />
            </AppProviders>
          </section>

          <section aria-labelledby="wrapped-gallery" className="pb-[100px] pt-[72px] at-most-767:pb-[64px] at-most-767:pt-[48px]">
            <div className="mx-auto max-w-[1280px] px-[48px] at-most-1023:px-[32px] at-most-767:px-[20px]">
              <h2 className="text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.15] tracking-[-.045em]" id="wrapped-gallery">
                Every moment, ready to post.
                <span className="block text-[#8a867e]">Save any scene as a story, or the whole year as a video.</span>
              </h2>
            </div>
            <ul className="mt-[40px] flex snap-x snap-mandatory gap-[16px] overflow-x-auto px-[max(48px,calc((100vw_-_1184px)/2))] pb-[24px] [scrollbar-width:none] at-most-1023:px-[32px] at-most-767:px-[20px] [&::-webkit-scrollbar]:hidden">
              {GALLERY.map((item) => (
                <li className="w-[220px] shrink-0 snap-start at-most-767:w-[180px]" key={item.src}>
                  <Image
                    alt={item.alt}
                    className="aspect-[9/16] w-full rounded-[18px] object-cover shadow-[0_0_0_1px_rgb(20_16_28/.06),0_24px_48px_-28px_rgb(20_16_28/.5)] transition-transform duration-300 ease-[cubic-bezier(.22,1,.36,1)] hover:-translate-y-1.5"
                    height={1280}
                    sizes="220px"
                    src={`/wrapped/examples/${item.src}.jpg`}
                    width={720}
                  />
                </li>
              ))}
            </ul>
          </section>

          {featured.length ? (
            <section aria-labelledby="wrapped-featured" className="pb-[100px] at-most-767:pb-[64px]">
              <div className="mx-auto max-w-[1280px] px-[48px] at-most-1023:px-[32px] at-most-767:px-[20px]">
                <h2 className="text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.15] tracking-[-.045em]" id="wrapped-featured">
                  Featured wraps.
                  <span className="block text-[#8a867e]">A few of this year&apos;s cards, shown with their owners&apos; OK.</span>
                </h2>
              </div>
              <ul className="mt-[40px] flex snap-x snap-mandatory gap-[20px] overflow-x-auto px-[max(48px,calc((100vw_-_1184px)/2))] pb-[24px] [scrollbar-width:none] at-most-1023:px-[32px] at-most-767:px-[20px] [&::-webkit-scrollbar]:hidden">
                {featured.map((feature) => (
                  <li className="w-[280px] shrink-0 snap-start at-most-767:w-[240px]" key={`${feature.section}-${feature.wrapped.id}-${feature.wrapped.stats.kind}`}>
                    <Link className="block rounded-[24px] transition-transform duration-300 ease-[cubic-bezier(.22,1,.36,1)] hover:-translate-y-1.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand" href={wrappedPath(feature.wrapped.id)}>
                      <WrappedCard wrapped={feature.wrapped} />
                    </Link>
                    {feature.title ? <p className="mt-[12px] text-[14px] tracking-[-.01em] text-valley-muted">{feature.title}</p> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="wrapped-faq" className="mx-auto grid max-w-[1280px] grid-cols-[.8fr_1.4fr] gap-[80px] px-[48px] pb-[110px] at-most-1023:gap-[40px] at-most-1023:px-[32px] at-most-767:grid-cols-1 at-most-767:px-[20px] at-most-767:pb-[70px]">
            <h2 className="text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.15] tracking-[-.045em]" id="wrapped-faq">
              Good to know.
            </h2>
            <dl className="grid gap-[8px]">
              {QUESTIONS.map((item) => (
                <div className="rounded-[20px] bg-[#fdfcfa] px-[22px] py-[18px] shadow-[0_0_0_1px_rgb(40_30_60/.06)]" key={item.question}>
                  <dt className="text-[16px] tracking-[-.02em] text-valley-ink">{item.question}</dt>
                  <dd className="mt-[6px] text-pretty text-[14px] leading-[1.7] text-valley-muted">{item.answer}</dd>
                </div>
              ))}
            </dl>
          </section>
        </main>
        <LandingFooter />
      </div>
    </PersonalizedIntl>
  );
}

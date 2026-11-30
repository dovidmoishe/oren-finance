import type { Metadata } from "next";
import Image from "next/image";
import { CardMaker } from "@/components/card/card-maker";
import { CardNav } from "@/components/card/card-nav";
import { ChunkLoadRecovery } from "@/components/chunk-load-recovery";
import { LandingFooter } from "@/components/landing/landing-footer";
import { PersonalizedIntl } from "@/i18n/personalized-intl";
import { pageMetadata } from "@/lib/seo";
import { AppProviders } from "../providers";

export const metadata: Metadata = pageMetadata({
  title: "Your X timeline in stocks",
  description: "Connect X and Oren finds the three stocks your recent posts point to, then makes a card you can share. For fun, not a recommendation.",
  path: "/card",
});

const STEPS = [
  { title: "Connect X.", copy: "Sign in to Oren and link your X account. Oren only reads." },
  { title: "Oren reads your posts.", copy: "It looks at up to 30 recent posts and your bio, and links what you talk about to the companies behind it." },
  { title: "Share your card.", copy: "Post it with prefilled text, or download the image. Your card links back here for friends to make theirs." },
];

const QUESTIONS = [
  { question: "Is this investment advice?", answer: "No. The card describes what you post about. It doesn't say what to buy, and it shows no prices or returns." },
  { question: "What does Oren read?", answer: "Your bio and up to 30 of your latest public posts, without replies or reposts. Oren reads them once and keeps only the card: your name, handle, picture and the three stocks." },
  { question: "Can I delete my card?", answer: "Yes. Delete it from this page and its link stops working." },
  { question: "Why didn't I get a card?", answer: "Protected accounts and accounts without recent posts can't be read. Oren also makes a limited number of cards each day." },
];

export default function CardPage() {
  return (
    <PersonalizedIntl>
      <ChunkLoadRecovery />
      <div className="relative min-h-screen overflow-x-clip bg-[#f9f9f7] text-[#111110]" id="top">
        <CardNav />
        <main>
          <section aria-labelledby="card-heading" className="mx-auto max-w-[1280px] px-[48px] pt-[24px] at-most-1023:px-[32px] at-most-767:px-[16px]">
            <div className="relative isolate overflow-hidden rounded-[28px] bg-[#fbf8f3] px-[56px] py-[64px] at-most-1023:px-[32px] at-most-767:rounded-[22px] at-most-767:px-[16px] at-most-767:pb-[36px] at-most-767:pt-[44px]">
              <Image alt="" aria-hidden className="pointer-events-none -z-2 object-cover object-[70%_center] opacity-90" fill priority sizes="(max-width: 767px) 220vw, 1184px" src="/landing/login-valley.webp" />
              <span aria-hidden className="pointer-events-none absolute inset-0 -z-1 bg-linear-to-r from-[#fbf8f3]/96 via-[#fbf8f3]/80 to-[#fbf8f3]/30 at-most-1023:bg-linear-to-b at-most-1023:from-[#fbf8f3]/95 at-most-1023:via-[#fbf8f3]/82 at-most-1023:to-[#fbf8f3]/60" />
              <AppProviders bare>
                <CardMaker />
              </AppProviders>
            </div>
          </section>

          <section aria-labelledby="card-how" className="mx-auto max-w-[1280px] px-[48px] pb-[90px] pt-[88px] at-most-1023:px-[32px] at-most-767:px-[20px] at-most-767:pb-[60px] at-most-767:pt-[56px]">
            <p className="mb-[16px] font-mono text-[10px] uppercase tracking-[.1em] text-[#969083]">How it works</p>
            <h2 className="text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.15] tracking-[-.045em]" id="card-how">
              Three steps.<br />
              <span className="text-[#8a867e]">About a minute.</span>
            </h2>
            <ol className="mt-[40px] grid grid-cols-3 gap-[16px] at-most-1023:grid-cols-1">
              {STEPS.map((step, index) => (
                <li className="desk-tile rounded-[24px] bg-[#fdfcfa] px-[26px] pb-[26px] pt-[24px]" key={step.title}>
                  <span className="font-mono text-[10px] tracking-[.06em] text-[#9a9186]">{String(index + 1).padStart(2, "0")}</span>
                  <h3 className="mt-[4px] text-[18px] font-medium tracking-[-.03em]">{step.title}</h3>
                  <p className="mt-[6px] text-pretty text-[14px] leading-[1.6] text-valley-muted">{step.copy}</p>
                </li>
              ))}
            </ol>
          </section>

          <section aria-labelledby="card-faq" className="mx-auto grid max-w-[1280px] grid-cols-[.8fr_1.4fr] gap-[80px] px-[48px] pb-[110px] at-most-1023:gap-[40px] at-most-1023:px-[32px] at-most-767:grid-cols-1 at-most-767:px-[20px] at-most-767:pb-[70px]">
            <h2 className="text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.15] tracking-[-.045em]" id="card-faq">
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

import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CardNav } from "@/components/card/card-nav";
import { TradingCard } from "@/components/card/trading-card";
import { XLogo } from "@/components/card/x-logo";
import { LandingFooter } from "@/components/landing/landing-footer";
import { pageMetadata, PRIVATE_ROBOTS } from "@/lib/seo";
import { cardImagePath, cardNumber, cardPath, cardRarity, displayName, makeYoursPath, withArticle } from "@/lib/x-card";
import { fetchCard } from "@/lib/x-card-server";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const card = await fetchCard(id);
  if (!card) return { title: "Card not found", robots: PRIVATE_ROBOTS };
  const tickers = card.picks.map((pick) => pick.ticker).join(", ");
  return pageMetadata({
    title: `${displayName(card)}'s timeline in stocks`,
    description: `@${card.username}'s posts point to ${tickers}. Make your own card from your X timeline on Oren.`,
    path: cardPath(card.id),
    image: { url: cardImagePath(card.id), width: 1200, height: 630, alt: `@${card.username}'s timeline in stocks: ${tickers}` },
    // Shared links are for people, not search results.
    robots: PRIVATE_ROBOTS,
  });
}

export default async function SharedCardPage({ params }: Props) {
  const { id } = await params;
  const card = await fetchCard(id);
  if (card === null) notFound();

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[#f9f9f7] text-[#111110]" id="top">
      <CardNav />
      <main className="mx-auto max-w-[1280px] px-[48px] pb-[110px] pt-[24px] at-most-1023:px-[32px] at-most-767:px-[16px] at-most-767:pb-[70px] at-most-767:pt-[24px]">
        {card ? (
          <div className="relative isolate overflow-hidden rounded-[28px] bg-[#fbf8f3] px-[56px] py-[64px] at-most-1023:px-[32px] at-most-767:rounded-[22px] at-most-767:px-[16px] at-most-767:pb-[40px] at-most-767:pt-[32px]">
          <Image alt="" aria-hidden className="pointer-events-none -z-2 object-cover object-[70%_center] opacity-90" fill priority sizes="(max-width: 767px) 220vw, 1184px" src="/landing/login-valley.webp" />
          <span aria-hidden className="pointer-events-none absolute inset-0 -z-1 bg-linear-to-r from-[#fbf8f3]/96 via-[#fbf8f3]/80 to-[#fbf8f3]/30 at-most-1023:bg-linear-to-b at-most-1023:from-[#fbf8f3]/95 at-most-1023:via-[#fbf8f3]/82 at-most-1023:to-[#fbf8f3]/60" />
          <div className="mx-auto grid max-w-[1040px] grid-cols-[minmax(0,1fr)] items-center gap-[48px] lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:gap-[72px]">
            <div className="flex flex-col items-center text-center lg:items-start lg:text-left">
              <h1 className="text-[clamp(2.2rem,4.6vw,3.6rem)] font-medium leading-[1.02] tracking-[-.055em] text-balance">
                @{card.username}&apos;s timeline,<span className="block text-valley-muted">in stocks.</span>
              </h1>
              <p className="mt-[16px] max-w-[420px] text-pretty text-[16px] leading-[1.6] text-[#474139]">
                Card {cardNumber(card.number)}, {withArticle(cardRarity(card.id))} pull. {card.source === "interests" ? "They picked three interests and Oren found the stocks behind them." : "Oren read their recent posts and found the stocks they point to."} What does yours point to?
              </p>
              <Link
                className="mt-[26px] inline-flex min-h-[48px] items-center justify-center gap-[9px] rounded-full bg-valley-ink px-[24px] text-[15px] font-medium text-white shadow-[0_12px_26px_-12px_rgb(18_15_11/.55)] transition-[transform,background-color] duration-150 hover:bg-[#2b2620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:scale-[.97] motion-reduce:transition-none"
                href={makeYoursPath(card.id)}
              >
                <XLogo className="size-[15px]" /> Make your card
              </Link>
              <p className="mt-[14px] max-w-[380px] text-pretty text-[12.5px] leading-[1.6] text-[#8a8378]">
                Cards describe what someone posts about. For fun, not a recommendation.
              </p>
            </div>
            <div className="relative order-first grid place-items-center lg:order-none">
              <span aria-hidden className="pointer-events-none absolute inset-[-12%] -z-1 rounded-full bg-[radial-gradient(closest-side,rgb(244_191_174/.55),rgb(175_167_202/.25)_55%,transparent)] blur-2xl" />
              <TradingCard card={card} className="mx-auto" />
            </div>
          </div>
          </div>
        ) : (
          <div className="mx-auto max-w-[520px] py-[80px] text-center" role="status">
            <h1 className="text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.15] tracking-[-.045em]">This card is taking a moment.</h1>
            <p className="mt-[12px] text-[15px] leading-[1.6] text-valley-muted">Oren couldn&apos;t load it just now. Refresh in a few seconds.</p>
          </div>
        )}
      </main>
      <LandingFooter />
    </div>
  );
}

import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AppProviders } from "@/app/providers";
import { CardBasket } from "@/components/card/card-basket";
import { CardNav } from "@/components/card/card-nav";
import { SharedCardIntro, SharedCardPending } from "@/components/card/shared-card-copy";
import { TradingCard } from "@/components/card/trading-card";
import { LandingFooter } from "@/components/landing/landing-footer";
import { PersonalizedIntl } from "@/i18n/personalized-intl";
import { pageMetadata, PRIVATE_ROBOTS } from "@/lib/seo";
import { cardImagePath, cardPath, displayName } from "@/lib/x-card";
import { redirectPath } from "@/lib/x-card-redirect";
import { fetchCard } from "@/lib/x-card-server";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const card = await fetchCard(id);
  if (!card) return { title: "Card not found", robots: PRIVATE_ROBOTS };
  const tickers = card.picks.map((pick) => pick.ticker).join(", ");
  return pageMetadata({
    title: `${displayName(card)}'s timeline in stocks`,
    description: `@${card.username}'s posts point to ${tickers}. Make a card from any X account on Oren.`,
    path: cardPath(card.id),
    image: { url: cardImagePath(card.id), width: 1200, height: 630, alt: `@${card.username}'s timeline in stocks: ${tickers}` },
    // Shared links are for people, not search results.
    robots: PRIVATE_ROBOTS,
  });
}

export default async function SharedCardPage({ params, searchParams }: Props) {
  const { id } = await params;
  const card = await fetchCard(id);
  if (card === null) notFound();
  // A link to a replaced card opens the current one, keeping the link's campaign tags.
  if (card && card.id !== id) redirect(redirectPath(card.id, await searchParams));

  // The visitor's language for the whole page, as /card: the root layout then leaves its
  // cookie banner and locale sync to PersonalizedIntl (see isPersonalizedPath).
  return (
    <PersonalizedIntl>
    <div className="relative min-h-screen overflow-x-clip bg-[#f9f9f7] text-[#111110]" id="top">
      <CardNav />
      <main className="mx-auto max-w-[1280px] px-[48px] pb-[110px] pt-[24px] at-most-1023:px-[32px] at-most-767:px-[16px] at-most-767:pb-[70px] at-most-767:pt-[24px]">
        {card ? (
          <div className="relative isolate py-[56px] at-most-767:py-[28px]">
          <div className="mx-auto grid max-w-[1040px] grid-cols-[minmax(0,1fr)] items-center gap-[48px] lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:gap-[72px]">
            <SharedCardIntro card={card} />
            <div className="order-first flex flex-col items-center gap-[20px] lg:order-none">
              <div className="relative grid w-full place-items-center">
                <span aria-hidden className="pointer-events-none absolute inset-[-12%] -z-1 rounded-full bg-[radial-gradient(closest-side,rgb(244_191_174/.55),rgb(175_167_202/.25)_55%,transparent)] blur-2xl" />
                <TradingCard card={card} className="mx-auto" />
              </div>
              <AppProviders bare>
                <CardBasket card={card} className="w-full max-w-[420px] at-most-767:max-w-[300px]" />
              </AppProviders>
            </div>
          </div>
          </div>
        ) : (
          <SharedCardPending />
        )}
      </main>
      <LandingFooter />
    </div>
    </PersonalizedIntl>
  );
}

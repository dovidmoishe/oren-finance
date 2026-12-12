import type { Metadata } from "next";
import { CardHowItWorks } from "@/components/card/card-how-it-works";
import { CardMaker } from "@/components/card/card-maker";
import { CardNav } from "@/components/card/card-nav";
import { ChunkLoadRecovery } from "@/components/chunk-load-recovery";
import { LandingFooter } from "@/components/landing/landing-footer";
import { PersonalizedIntl } from "@/i18n/personalized-intl";
import { pageMetadata } from "@/lib/seo";
import { cardImagePath, displayName } from "@/lib/x-card";
import { fetchCard } from "@/lib/x-card-server";
import { AppProviders } from "../providers";

const page = {
  title: "Your X timeline in stocks",
  description: "Type any X username and Oren finds the three stocks its recent posts point to, then makes a card you can share. Nothing to connect. For fun, not a recommendation.",
  path: "/card",
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** A shared link is `/card?ref=<card id>`: its preview on X is that card, the page stays the maker. */
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { ref } = await searchParams;
  const card = typeof ref === "string" ? await fetchCard(ref) : undefined;
  if (!card) return pageMetadata(page);
  const tickers = card.picks.map((pick) => pick.ticker).join(", ");
  return pageMetadata({
    ...page,
    title: `${displayName(card)}'s timeline in stocks`,
    description: `@${card.username}'s posts point to ${tickers}. Make a card from any X account on Oren.`,
    image: { url: cardImagePath(card.id), width: 1200, height: 630, alt: `@${card.username}'s timeline in stocks: ${tickers}` },
  });
}

export default function CardPage() {
  return (
    <PersonalizedIntl>
      <ChunkLoadRecovery />
      <div className="relative min-h-screen overflow-x-clip bg-[#f9f9f7] text-[#111110]" id="top">
        <CardNav />
        <main>
          <section aria-labelledby="card-heading" className="mx-auto max-w-[1280px] px-[48px] pt-[24px] at-most-1023:px-[32px] at-most-767:px-[16px]">
            <div className="relative isolate py-[56px] at-most-767:py-[28px]">
              <AppProviders bare>
                <CardMaker />
              </AppProviders>
            </div>
          </section>

          <CardHowItWorks />
        </main>
        <LandingFooter />
      </div>
    </PersonalizedIntl>
  );
}

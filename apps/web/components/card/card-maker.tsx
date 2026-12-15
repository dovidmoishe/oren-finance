"use client";

import { ArrowUpRight, LayoutGrid } from "lucide-react";
import Link from "next/link";
import { useId } from "react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { useCardWall } from "@/hooks/queries/x-card";
import { useCardMaker } from "@/hooks/use-card-maker";
import { useT } from "@/i18n/i18n";
import { cardPath, CARD_WALL_PATH, type Rarity } from "@/lib/x-card";
import { cardHeading } from "./card-button";
import { FoilPack, MakingSteps } from "./card-making";
import { CardMeanwhile } from "./card-meanwhile";
import { CardNotice } from "./card-notice";
import { CardQueue } from "./card-queue";
import { UsernameForm } from "./username-form";
import { InterestPicker } from "./interest-picker";
import { TradingCard, type TradingCardData } from "./trading-card";

/** Original posts read per card, as the API's default `X_CARD_POSTS`. */
const POSTS_READ = 30;

/** Issuer logos for the example cards, as the market catalog serves them. */
const LOGOS = {
  AAPL: "https://api.tokens.xyz/logos/xstocks/AAPLx.png",
  COIN: "https://api.tokens.xyz/logos/xstocks/COINx.png",
  MSFT: "https://api.tokens.xyz/logos/xstocks/MSFTx.png",
  NFLX: "https://api.tokens.xyz/logos/xstocks/NFLXx.png",
  NVDA: "https://api.tokens.xyz/logos/xstocks/NVDAx.png",
  SBUX: "https://storage.googleapis.com/tokens-asset-logos-prd/solana/iPFqjcZQTNMNXA4kbShbMhfAVD8yr8Uq9UtXMV6ondo.webp",
  TSLA: "https://api.tokens.xyz/logos/xstocks/TSLAx.png",
};

const EXAMPLE_CARD: TradingCardData = {
  id: "example-card",
  number: 42,
  username: "yourhandle",
  name: "You",
  label: "Coffee-fuelled builder",
  source: "posts",
  postsRead: POSTS_READ,
  picks: [
    { assetId: "", ticker: "NVDA", name: "NVIDIA", logo: LOGOS.NVDA, theme: "late-night coding sessions", posts: 6 },
    { assetId: "", ticker: "SBUX", name: "Starbucks", logo: LOGOS.SBUX, theme: "morning coffee runs", posts: 4 },
    { assetId: "", ticker: "TSLA", name: "Tesla", logo: LOGOS.TSLA, theme: "road trip plans", posts: 3 },
  ],
};

/** Two more example pulls fanned behind the first, so the hero reads as a set of collectibles. */
const FAN_CARDS: { card: TradingCardData; rarity: Rarity; className: string }[] = [
  {
    rarity: "Epic",
    className: "-translate-x-[24%] translate-y-[6%] -rotate-[9deg]",
    card: {
      id: "example-epic",
      number: 7,
      username: "gamerhandle",
      name: "Night shift",
      label: "Patch-notes reader",
      source: "posts",
      postsRead: POSTS_READ,
      picks: [
        { assetId: "", ticker: "NFLX", name: "Netflix", logo: LOGOS.NFLX, theme: "binge weekends", posts: 7 },
        { assetId: "", ticker: "AAPL", name: "Apple", logo: LOGOS.AAPL, theme: "new phone takes", posts: 5 },
        { assetId: "", ticker: "MSFT", name: "Microsoft", logo: LOGOS.MSFT, theme: "console wars", posts: 2 },
      ],
    },
  },
  {
    rarity: "Legendary",
    className: "translate-x-[24%] translate-y-[6%] rotate-[9deg]",
    card: {
      id: "example-legendary",
      number: 1,
      username: "onchain",
      name: "Early",
      label: "Always on Solana",
      source: "posts",
      postsRead: POSTS_READ,
      picks: [
        { assetId: "", ticker: "COIN", name: "Coinbase", logo: LOGOS.COIN, theme: "exchange listings", posts: 9 },
        { assetId: "", ticker: "NVDA", name: "NVIDIA", logo: LOGOS.NVDA, theme: "AI launches", posts: 4 },
        { assetId: "", ticker: "TSLA", name: "Tesla", logo: LOGOS.TSLA, theme: "launch streams", posts: 2 },
      ],
    },
  },
];

const cardGrid = "grid grid-cols-[minmax(0,1fr)] items-center gap-[44px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-[48px]";
const quietLink = "inline-flex min-h-[36px] items-center gap-[4px] text-[13.5px] text-valley-muted underline-offset-4 hover:text-valley-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
const cardColumn = "mx-auto flex w-full max-w-[520px] flex-col items-center text-center lg:mx-0 lg:items-start lg:text-left";

export function CardMaker() {
  const t = useT();
  const auth = useOrenAuth();
  // Public: a signed-in visitor's token only records who made the card.
  const maker = useCardMaker(auth.authenticated ? auth.getAccessToken : undefined);
  const { view } = maker;
  const noticeId = useId();
  const { total } = useCardWall();

  return (
    <div className={cardGrid}>
      <div className={cardColumn}>
        <h1 className={cardHeading} id="card-heading">
          {t("card.heading")}<span className="block text-valley-muted">{t("card.headingAccent")}</span>
        </h1>
        <p className="mt-[18px] max-w-[440px] text-pretty text-[16px] leading-[1.6] text-[#474139] at-most-767:text-[15px]">{t("card.intro")}</p>

        <div aria-live="polite" className="mt-[28px] flex w-full flex-col items-center lg:items-start">
          {view.kind === "form" || view.kind === "queue" ? (
            <>
              <UsernameForm
                draft={maker.draft}
                invalid={view.kind === "form" && view.notice?.kind === "invalid"}
                noticeId={view.kind === "queue" || view.notice ? noticeId : undefined}
                onChange={maker.setDraft}
                onSubmit={maker.submit}
              />
              <p className="mt-[10px] w-full max-w-[460px] text-pretty text-center text-[13px] leading-[1.5] text-[#6f685e] lg:text-left">{t("card.trust")}</p>
              {view.kind === "form" && view.notice ? <CardNotice id={noticeId} notice={view.notice} onRetry={maker.submit} /> : null}
              {view.kind === "queue" ? <CardQueue id={noticeId} key={view.turn} onPickInterests={maker.skipQueue} seconds={view.seconds} username={view.username} /> : null}
            </>
          ) : null}
          {view.kind === "making" ? (
            <>
              <MakingSteps from={view.from} key={view.from} />
              <CardMeanwhile />
            </>
          ) : null}
          {view.kind === "interests" ? (
            <InterestPicker failed={view.failed} onBack={maker.back} onPick={maker.pickInterests} reason={view.reason} username={view.username} />
          ) : null}
        </div>

        {view.kind === "form" || view.kind === "queue" ? (
          <>
            <p className="mt-[18px] max-w-[440px] text-pretty text-[12.5px] leading-[1.6] text-[#8a8378]">{t("card.readOnly", { posts: POSTS_READ })}</p>
            <div className="mt-[12px] flex flex-wrap items-center justify-center gap-x-[18px] gap-y-[2px] lg:justify-start">
              {total ? (
                <Link className={quietLink} href={CARD_WALL_PATH}>
                  <LayoutGrid aria-hidden className="size-[14px]" /> {t("card.wallCount", { count: total })}
                </Link>
              ) : null}
              {maker.lastCard ? (
                <Link className={quietLink} href={cardPath(maker.lastCard.id)}>
                  {t("card.lastCard", { username: maker.lastCard.username })} <ArrowUpRight aria-hidden className="size-[14px]" />
                </Link>
              ) : null}
            </div>
          </>
        ) : null}
      </div>

      <div className={`relative mx-auto grid w-full max-w-[420px] place-items-center py-[8px] ${view.kind === "making" ? "order-first lg:order-none at-most-1023:max-w-[210px]" : ""}`}>
        <span aria-hidden className="pointer-events-none absolute inset-[-10%] -z-1 rounded-full bg-[radial-gradient(closest-side,rgb(244_191_174/.55),rgb(175_167_202/.25)_55%,transparent)] blur-2xl" />
        {view.kind === "making" ? (
          <FoilPack />
        ) : (
          <div className="relative w-full">
            <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 at-most-767:hidden" inert>
              {FAN_CARDS.map((fan) => (
                <TradingCard card={fan.card} className={`absolute inset-x-0 top-0 mx-auto max-w-[330px] scale-[.9] brightness-[.97] ${fan.className}`} key={fan.card.id} rarity={fan.rarity} />
              ))}
            </div>
            <TradingCard card={EXAMPLE_CARD} className="relative mx-auto" rarity="Rare" />
            <p className="mt-[18px] text-center font-mono text-[10px] uppercase tracking-[.1em] text-[#969083]">{t("card.exampleCard")}</p>
          </div>
        )}
      </div>
    </div>
  );
}

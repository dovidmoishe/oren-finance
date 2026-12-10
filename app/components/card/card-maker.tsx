"use client";

import { useSyncExternalStore } from "react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { privyNeededOnLoad } from "@/components/auth/privy-session-hint";
import { useCardMaker } from "@/hooks/use-card-maker";
import { useT } from "@/i18n/i18n";
import { CardButton } from "./card-button";
import { FoilPack, MakingSteps } from "./card-making";
import { CardResult, cardHeading } from "./card-result";
import { ErrorNote, InterestPicker } from "./interest-picker";
import type { Rarity } from "@/lib/x-card";
import { TradingCard, type TradingCardData } from "./trading-card";
import { XLogo } from "./x-logo";

/** Original posts read per card, as the API's default `X_CARD_POSTS`. */
const POSTS_READ = 30;
const noop = () => () => {};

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
      picks: [
        { assetId: "", ticker: "COIN", name: "Coinbase", logo: LOGOS.COIN, theme: "exchange listings", posts: 9 },
        { assetId: "", ticker: "NVDA", name: "NVIDIA", logo: LOGOS.NVDA, theme: "AI launches", posts: 4 },
        { assetId: "", ticker: "TSLA", name: "Tesla", logo: LOGOS.TSLA, theme: "launch streams", posts: 2 },
      ],
    },
  },
];

const cardGrid = "grid grid-cols-[minmax(0,1fr)] items-center gap-[44px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-[48px]";
const cardColumn = "mx-auto flex max-w-[520px] flex-col items-center text-center lg:mx-0 lg:items-start lg:text-left";

export function CardMaker() {
  const t = useT();
  const auth = useOrenAuth();
  const sessionHint = useSyncExternalStore(noop, privyNeededOnLoad, () => false);
  const { view, xUsername, make, retry, makeFromInterests, connect, signInFirst, cleared } = useCardMaker(auth);
  // Restoring a saved session, or on the way to or back from X: Connect X waits rather than
  // offering a second trip to X.
  const restoring = !auth.authenticated && ((sessionHint && !auth.ready && !auth.restoreTimedOut && !auth.restoreError) || Boolean(auth.oauthPending));

  if (view.kind === "done") return <CardResult key={view.card.id} card={view.card} onDeleted={cleared} onReadPosts={make} />;

  return (
    <div className={cardGrid}>
      <div className={cardColumn}>
        <h1 className={cardHeading} id="card-heading">
          {t("card.heading")}<span className="block text-valley-muted">{t("card.headingAccent")}</span>
        </h1>
        <p className="mt-[18px] max-w-[440px] text-pretty text-[16px] leading-[1.6] text-[#474139] at-most-767:text-[15px]">{t("card.intro")}</p>

        <div aria-live="polite" className="mt-[28px] flex w-full flex-col items-center lg:items-start">
          {view.kind === "intro" || view.kind === "link" ? (
            <CardButton busy={restoring} onClick={connect}>
              <XLogo className="size-[15px]" /> {restoring ? t("card.restoring") : t("card.connectX")}
            </CardButton>
          ) : null}
          {view.kind === "intro" && !restoring ? (
            <button className="mt-[14px] text-[13.5px] text-valley-muted underline-offset-4 hover:text-valley-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" onClick={signInFirst} type="button">
              {t("card.haveAccount")}
            </button>
          ) : null}
          {view.kind === "intro" && auth.error ? (
            <p className="mt-[14px] max-w-[440px] text-pretty text-[13.5px] leading-[1.6] text-[#9a3b2b]" role="alert">{t("card.xSignInFailed")}</p>
          ) : null}
          {view.kind === "link" && auth.error ? (
            <p className="mt-[14px] max-w-[440px] text-pretty text-[13.5px] leading-[1.6] text-[#9a3b2b]" role="alert">{t("card.linkFailed")}</p>
          ) : null}
          {view.kind === "checking" ? <CardButton busy>{t("card.checking")}</CardButton> : null}
          {view.kind === "make" ? (
            <CardButton onClick={make}>{xUsername ? t("card.makeAs", { username: xUsername }) : t("card.make")}</CardButton>
          ) : null}
          {view.kind === "making" ? <MakingSteps from={view.from} key={view.from} /> : null}
          {view.kind === "interests" ? <InterestPicker onPick={makeFromInterests} reason={view.reason} /> : null}
          {view.kind === "error" ? <ErrorNote onRetry={retry} /> : null}
        </div>

        {view.kind === "interests" ? null : (
          <p className="mt-[18px] max-w-[440px] text-pretty text-[12.5px] leading-[1.6] text-[#8a8378]">{t("card.readOnly", { posts: POSTS_READ })}</p>
        )}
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

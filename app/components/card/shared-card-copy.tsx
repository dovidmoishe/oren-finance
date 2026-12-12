"use client";

import { Download, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import { useT } from "@/i18n/i18n";
import { cardImagePath, cardNumber, cardRarity, makeYoursPath, shareIntentUrl } from "@/lib/x-card";
import { handlesSnapshot, lastCardSnapshot, madeHere, subscribeLastCard } from "@/lib/x-card-visitor";
import { recordCardAction } from "@/services/x-card-service";
import type { XCard } from "@/types/x-card";
import { cardSecondaryLink } from "./card-button";
import { CardSharePanel } from "./card-share-panel";
import { XLogo } from "./x-logo";

const heading = "text-[clamp(2.2rem,4.6vw,3.6rem)] font-medium leading-[1.02] tracking-[-.055em] text-balance";
const disclaimer = "mt-[14px] max-w-[380px] text-pretty text-[12.5px] leading-[1.6] text-[#8a8378]";

/** Whether this browser made this card or one for its handle: it then leads with sharing, in the first person. */
function useMadeHere(card: XCard) {
  const last = useSyncExternalStore(subscribeLastCard, lastCardSnapshot, () => null);
  const handles = useSyncExternalStore(subscribeLastCard, handlesSnapshot, () => null);
  return useMemo(() => madeHere(card, last, handles), [card, last, handles]);
}

/**
 * The shared card page's heading and actions, in the visitor's language. Whoever just made
 * the card here gets the share actions first; everyone else is invited to make their own, and
 * can still post or download this one (its owner on another device among them).
 */
export function SharedCardIntro({ card }: { card: XCard }) {
  const t = useT();
  const mine = useMadeHere(card);
  const pulled = `${t("card.shared.pulled", { number: cardNumber(card.number), rarity: cardRarity(card.id) })} ${card.source === "interests" ? t("card.shared.fromInterests") : t("card.shared.fromPosts")}`;

  if (mine) {
    return (
      <div className="flex min-w-0 flex-col items-center text-center lg:items-start lg:text-left">
        <h1 className={heading}>
          {t("card.result.pulled", { rarity: cardRarity(card.id) })}
          <span className="block text-valley-muted">{t("card.result.shareOnX")}</span>
        </h1>
        <p className="mt-[16px] max-w-[420px] text-pretty text-[16px] leading-[1.6] text-[#474139]">{pulled}</p>
        <div className="mt-[24px] w-full">
          <CardSharePanel card={card} mine />
        </div>
        <Link
          className="mt-[18px] inline-flex min-h-[36px] items-center gap-[6px] text-[13.5px] text-valley-muted underline-offset-4 hover:text-valley-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          href="/card"
        >
          <Plus aria-hidden className="size-[14px]" /> {t("card.shared.makeAnother")}
        </Link>
        <p className={disclaimer}>{t("card.shared.disclaimer")}</p>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col items-center text-center lg:items-start lg:text-left">
      <h1 className={heading}>
        {t("card.shared.heading", { username: card.username })}
        <span className="block text-valley-muted">{t("card.shared.headingAccent")}</span>
      </h1>
      <p className="mt-[16px] max-w-[420px] text-pretty text-[16px] leading-[1.6] text-[#474139]">
        {pulled} {t("card.shared.question")}
      </p>
      <div className="mt-[26px] flex flex-wrap items-center justify-center gap-[10px] lg:justify-start">
        <Link
          className="inline-flex min-h-[48px] items-center justify-center gap-[9px] rounded-full bg-valley-ink px-[24px] text-[15px] font-medium text-white shadow-[0_12px_26px_-12px_rgb(18_15_11/.55)] transition-[transform,background-color] duration-150 hover:bg-[#2b2620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:scale-[.97] motion-reduce:transition-none"
          href={makeYoursPath(card.id)}
        >
          <XLogo className="size-[15px]" /> {t("card.shared.make")}
        </Link>
        <a className={cardSecondaryLink} href={shareIntentUrl(card, false)} onClick={() => recordCardAction(card.id, "post")} rel="noopener noreferrer" target="_blank">
          <XLogo className="size-[15px]" /> {t("card.share.postOnX")}
        </a>
        <a className={cardSecondaryLink} download href={cardImagePath(card.id, true)} onClick={() => recordCardAction(card.id, "download")}>
          <Download aria-hidden size={16} /> {t("card.share.downloadImage")}
        </a>
      </div>
      <p className={disclaimer}>{t("card.shared.disclaimer")}</p>
    </div>
  );
}

/** Shown when the card couldn't be loaded just now (not when it doesn't exist). */
export function SharedCardPending() {
  const t = useT();
  return (
    <div className="mx-auto max-w-[520px] py-[80px] text-center" role="status">
      <h1 className="text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.15] tracking-[-.045em]">{t("card.shared.pendingTitle")}</h1>
      <p className="mt-[12px] text-[15px] leading-[1.6] text-valley-muted">{t("card.shared.pendingBody")}</p>
    </div>
  );
}

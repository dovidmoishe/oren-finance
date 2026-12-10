"use client";

import Link from "next/link";
import { useT } from "@/i18n/i18n";
import { cardNumber, cardRarity, makeYoursPath } from "@/lib/x-card";
import type { XCard } from "@/types/x-card";
import { XLogo } from "./x-logo";

/** The shared card page's heading, intro and call to make a card, in the visitor's language. */
export function SharedCardIntro({ card }: { card: Pick<XCard, "id" | "number" | "username" | "source"> }) {
  const t = useT();
  return (
    <div className="flex flex-col items-center text-center lg:items-start lg:text-left">
      <h1 className="text-[clamp(2.2rem,4.6vw,3.6rem)] font-medium leading-[1.02] tracking-[-.055em] text-balance">
        {t("card.shared.heading", { username: card.username })}
        <span className="block text-valley-muted">{t("card.shared.headingAccent")}</span>
      </h1>
      <p className="mt-[16px] max-w-[420px] text-pretty text-[16px] leading-[1.6] text-[#474139]">
        {t("card.shared.pulled", { number: cardNumber(card.number), rarity: cardRarity(card.id) })}{" "}
        {card.source === "interests" ? t("card.shared.fromInterests") : t("card.shared.fromPosts")}{" "}
        {t("card.shared.question")}
      </p>
      <Link
        className="mt-[26px] inline-flex min-h-[48px] items-center justify-center gap-[9px] rounded-full bg-valley-ink px-[24px] text-[15px] font-medium text-white shadow-[0_12px_26px_-12px_rgb(18_15_11/.55)] transition-[transform,background-color] duration-150 hover:bg-[#2b2620] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:scale-[.97] motion-reduce:transition-none"
        href={makeYoursPath(card.id)}
      >
        <XLogo className="size-[15px]" /> {t("card.shared.make")}
      </Link>
      <p className="mt-[14px] max-w-[380px] text-pretty text-[12.5px] leading-[1.6] text-[#8a8378]">{t("card.shared.disclaimer")}</p>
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

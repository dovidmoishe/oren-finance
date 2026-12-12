"use client";

import { ArrowLeft, Check } from "lucide-react";
import { useState } from "react";
import type { FallbackReason } from "@/hooks/use-card-maker";
import { useT, type MessageKey } from "@/i18n/i18n";
import { X_CARD_INTERESTS, type XCardInterest } from "@/types/x-card";
import { CardButton } from "./card-button";

const PICKS = 3;

const FALLBACK_COPY: Record<FallbackReason, { title: MessageKey; body: MessageKey }> = {
  busy: { title: "card.fallback.busyTitle", body: "card.fallback.busyBody" },
  no_posts: { title: "card.fallback.noPostsTitle", body: "card.fallback.noPostsBody" },
  no_match: { title: "card.fallback.noMatchTitle", body: "card.fallback.noMatchBody" },
  unavailable: { title: "card.fallback.unavailableTitle", body: "card.fallback.unavailableBody" },
};

/** Adds or removes an interest, never holding more than three. Pure. */
export function toggleInterest(current: XCardInterest[], id: XCardInterest): XCardInterest[] {
  if (current.includes(id)) return current.filter((item) => item !== id);
  return current.length < PICKS ? [...current, id] : current;
}

/**
 * The free card: when X can't be read, people pick three interests and get a card under the
 * handle they typed. `failed` says the last try didn't make one.
 */
export function InterestPicker({ reason, username, failed, onPick, onBack }: {
  reason: FallbackReason;
  username: string;
  failed: boolean;
  onPick: (interests: XCardInterest[]) => void;
  onBack: () => void;
}) {
  const t = useT();
  const [picked, setPicked] = useState<XCardInterest[]>([]);
  const copy = FALLBACK_COPY[reason];
  return (
    <div className="w-full max-w-[480px] text-left">
      <p className="text-[16px] font-medium tracking-[-.02em] text-valley-ink">{t(copy.title, { username })}</p>
      <p className="mt-[4px] text-pretty text-[14px] leading-[1.6] text-valley-muted">{t(copy.body, { username })}</p>
      <div aria-label={t("card.interests.group")} className="mt-[16px] flex flex-wrap gap-[8px]" role="group">
        {X_CARD_INTERESTS.map((interest) => {
          const on = picked.includes(interest.id);
          return (
            <button
              aria-pressed={on}
              className="inline-flex min-h-[38px] items-center gap-[6px] rounded-full bg-white/85 px-[14px] text-[13.5px]! font-medium! text-valley-ink shadow-[0_0_0_1px_rgb(40_30_60/.1)] transition-[box-shadow,background-color,transform] duration-150 hover:shadow-[0_0_0_1px_rgb(40_30_60/.22)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:scale-[.97] disabled:opacity-45 disabled:active:scale-100 aria-pressed:bg-valley-ink aria-pressed:text-white aria-pressed:shadow-none motion-reduce:transition-none"
              disabled={!on && picked.length === PICKS}
              key={interest.id}
              onClick={() => setPicked((current) => toggleInterest(current, interest.id))}
              type="button"
            >
              {on ? <Check aria-hidden className="size-[13px]" strokeWidth={2.6} /> : null}
              {t(`card.interests.${interest.id}`)}
            </button>
          );
        })}
      </div>
      <div className="mt-[18px] flex flex-wrap items-center gap-[14px]">
        <CardButton disabled={picked.length !== PICKS} onClick={() => onPick(picked)}>
          {t("card.make")}
        </CardButton>
        <span className="text-[13px] tabular-nums text-valley-muted">{t("card.interests.picked", { count: picked.length, total: PICKS })}</span>
      </div>
      {failed ? <p className="mt-[12px] text-pretty text-[13.5px] leading-[1.6] text-[#9a3b2b]" role="alert">{t("card.error.body")}</p> : null}
      <button className="mt-[14px] inline-flex min-h-[36px] items-center gap-[6px] text-[13.5px] text-valley-muted underline-offset-4 hover:text-valley-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" onClick={onBack} type="button">
        <ArrowLeft aria-hidden className="size-[14px]" /> {t("card.interests.back")}
      </button>
    </div>
  );
}

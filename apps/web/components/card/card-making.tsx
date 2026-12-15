"use client";

import { Check, LoaderCircle } from "lucide-react";
import Image from "next/image";
import { useEffect, useState } from "react";
import { useT, type MessageKey } from "@/i18n/i18n";

const STEPS: Record<"posts" | "interests", { labels: MessageKey[]; at: number[] }> = {
  posts: { labels: ["card.steps.readPosts", "card.steps.matchPosts", "card.steps.draw"], at: [3_500, 9_000] },
  interests: { labels: ["card.steps.matchInterests", "card.steps.draw"], at: [700] },
};

/** The sealed foil pack, waiting in the light while the card is made. */
export function FoilPack() {
  const t = useT();
  return (
    <div className="relative mx-auto w-full max-w-[320px] py-[10px]" role="img" aria-label={t("card.openingPack")}>
      <div className="relative aspect-[2/3] animate-[pack-wobble_2.6s_ease-in-out_infinite] motion-reduce:animate-none">
        <Image alt="" className="object-contain drop-shadow-[0_30px_40px_rgb(60_40_70/.35)]" fill priority sizes="320px" src="/card/foil-pack.webp" />
        <span
          aria-hidden
          className="absolute inset-0 bg-[linear-gradient(105deg,transparent_35%,rgb(255_247_209/.75)_47%,rgb(252_221_255/.55)_51%,transparent_63%)] bg-[length:250%_100%] mix-blend-screen [mask-image:url(/card/foil-pack.webp)] [mask-position:center] [mask-repeat:no-repeat] [mask-size:contain] animate-[pack-gleam_2.2s_ease-in-out_infinite] motion-reduce:animate-none"
        />
      </div>
      <span aria-hidden className="mx-auto mt-[6px] block h-[22px] w-[62%] rounded-[50%] bg-[#4c3943]/25 blur-[14px]" />
    </div>
  );
}

/** The making checklist. Steps advance on a timer: the API answers once, at the end. */
export function MakingSteps({ from }: { from: "posts" | "interests" }) {
  const t = useT();
  const { labels, at } = STEPS[from];
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timers = at.map((delay, index) => setTimeout(() => setStep(index + 1), delay));
    return () => timers.forEach(clearTimeout);
  }, [at]);
  return (
    <ol aria-label={t("card.makingLabel")} className="grid w-full max-w-[340px] gap-[8px] text-left">
      {labels.map((label, index) => {
        const state = index < step ? "done" : index === step ? "active" : "next";
        return (
          <li
            className="flex items-center gap-[10px] rounded-[14px] bg-white/80 px-[14px] py-[10px] text-[14px] shadow-[0_0_0_1px_rgb(40_30_60/.06)] data-[state=next]:text-[#9a9186]"
            data-state={state}
            key={label}
          >
            <span aria-hidden className="grid size-[18px] place-items-center">
              {state === "done" ? (
                <Check className="size-[15px] text-brand-text" strokeWidth={2.6} />
              ) : state === "active" ? (
                <LoaderCircle className="size-[15px] animate-spin text-brand-text motion-reduce:animate-none" />
              ) : (
                <span className="size-[6px] rounded-full bg-[#cfc8bd]" />
              )}
            </span>
            {t(label)}
            <span className="sr-only">{state === "done" ? t("card.stepDone") : state === "active" ? t("card.stepActive") : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}

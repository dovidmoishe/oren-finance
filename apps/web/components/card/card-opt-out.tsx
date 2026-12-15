"use client";

import { ArrowLeft, Check } from "lucide-react";
import Link from "next/link";
import { useId } from "react";
import { useCardOptOut, type OptOutOutcome } from "@/hooks/use-card-opt-out";
import { useT } from "@/i18n/i18n";
import { CARD_WALL_PATH } from "@/lib/x-card";
import { cardHeading } from "./card-button";
import { UsernameForm } from "./username-form";

const box = "mt-[14px] w-full max-w-[460px] rounded-[18px] bg-white/85 px-[18px] py-[16px] text-left shadow-[0_0_0_1px_rgb(40_30_60/.07)]";
const title = "text-[15px] font-medium tracking-[-.02em] text-valley-ink";
const body = "mt-[4px] text-pretty text-[14px] leading-[1.6] text-valley-muted";

/** Keeps a handle off Oren cards: one field, one button, and what happened. */
export function CardOptOut() {
  const t = useT();
  const form = useCardOptOut();
  const noticeId = useId();
  const { outcome } = form;

  return (
    <div className="mx-auto flex w-full max-w-[560px] flex-col items-center text-center">
      <h1 className={cardHeading}>
        {t("card.optOut.heading")}
        <span className="block text-valley-muted">{t("card.optOut.headingAccent")}</span>
      </h1>
      <p className="mt-[18px] max-w-[480px] text-pretty text-[16px] leading-[1.6] text-[#474139] at-most-767:text-[15px]">{t("card.optOut.intro")}</p>
      <ul className="mt-[18px] grid w-full max-w-[460px] gap-[6px] text-left text-[14px] leading-[1.5] text-[#474139]">
        {(["deletes", "wall", "reads"] as const).map((item) => (
          <li className="flex items-start gap-[8px]" key={item}>
            <Check aria-hidden className="mt-[3px] size-[14px] shrink-0 text-brand-text" strokeWidth={2.6} />
            {t(`card.optOut.${item}`)}
          </li>
        ))}
      </ul>

      <div aria-live="polite" className="mt-[26px] flex w-full flex-col items-center">
        <UsernameForm
          busy={form.busy}
          draft={form.draft}
          invalid={outcome?.kind === "invalid"}
          noticeId={outcome ? noticeId : undefined}
          onChange={form.setDraft}
          onSubmit={form.submit}
          submitLabel={t("card.optOut.submit")}
        />
        {outcome ? <OptOutNotice id={noticeId} outcome={outcome} /> : null}
      </div>

      <p className="mt-[18px] max-w-[440px] text-pretty text-[12.5px] leading-[1.6] text-[#8a8378]">{t("card.optOut.anyone")}</p>
      <Link
        className="mt-[18px] inline-flex min-h-[36px] items-center gap-[6px] text-[13.5px] text-valley-muted underline-offset-4 hover:text-valley-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        href={CARD_WALL_PATH}
      >
        <ArrowLeft aria-hidden className="size-[14px]" /> {t("card.optOut.backToWall")}
      </Link>
    </div>
  );
}

function OptOutNotice({ id, outcome }: { id: string; outcome: OptOutOutcome }) {
  const t = useT();
  switch (outcome.kind) {
    case "done":
      return (
        <div className={box} id={id} role="status">
          <p className={title}>{t("card.optOut.doneTitle", { username: outcome.username })}</p>
          <p className={body}>{t("card.optOut.doneBody")}</p>
        </div>
      );
    case "invalid":
      return (
        <div className={box} id={id} role="alert">
          <p className={title}>{t("card.notice.invalidTitle")}</p>
          <p className={body}>{t("card.notice.invalidBody")}</p>
        </div>
      );
    case "limited":
      return (
        <div className={box} id={id} role="status">
          <p className={title}>{t("card.notice.tooManyTries")}</p>
        </div>
      );
    case "error":
      return (
        <div className={box} id={id} role="status">
          <p className={title}>{t("card.error.title")}</p>
          <p className={body}>{t("card.optOut.failedBody")}</p>
        </div>
      );
  }
}

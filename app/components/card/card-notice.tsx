"use client";

import { RotateCcw } from "lucide-react";
import type { CardNotice as Notice } from "@/hooks/use-card-maker";
import { useT } from "@/i18n/i18n";
import { retryWait } from "@/lib/x-card";

const box = "mt-[14px] w-full max-w-[460px] rounded-[18px] bg-white/85 px-[18px] py-[16px] text-left shadow-[0_0_0_1px_rgb(40_30_60/.07)]";
const title = "text-[15px] font-medium tracking-[-.02em] text-valley-ink";
const body = "mt-[4px] text-pretty text-[14px] leading-[1.6] text-valley-muted";

/** What happened to the last try, under the username field. */
export function CardNotice({ id, notice, onRetry }: { id?: string; notice: Notice; onRetry: () => void }) {
  const t = useT();
  switch (notice.kind) {
    case "invalid":
      return (
        <div className={box} id={id} role="alert">
          <p className={title}>{t("card.notice.invalidTitle")}</p>
          <p className={body}>{t("card.notice.invalidBody")}</p>
        </div>
      );
    case "notFound":
      return (
        <div className={box} id={id} role="status">
          <p className={title}>{t("card.notice.notFoundTitle", { username: notice.username })}</p>
          <p className={body}>{t("card.notice.notFoundBody")}</p>
        </div>
      );
    case "optedOut":
      return (
        <div className={box} id={id} role="status">
          <p className={title}>{t("card.notice.optedOutTitle", { username: notice.username })}</p>
          <p className={body}>{t("card.notice.optedOutBody")}</p>
        </div>
      );
    case "limited": {
      const wait = retryWait(notice.retryAfterSeconds);
      return (
        <div className={box} id={id} role="status">
          <p className={title}>{t("card.notice.limitedTitle")}</p>
          <p className={body}>{wait.unit === "minutes" ? t("card.notice.limitedMinutes", { count: wait.count }) : t("card.notice.limitedHours", { count: wait.count })}</p>
        </div>
      );
    }
    case "tooManyTries":
      return (
        <div className={box} id={id} role="status">
          <p className={title}>{t("card.notice.tooManyTries")}</p>
        </div>
      );
    case "error":
      return (
        <div className={box} id={id} role="status">
          <p className={title}>{t("card.error.title")}</p>
          <p className={body}>{t("card.error.body")}</p>
          <button className="mt-[12px] inline-flex min-h-[36px] items-center gap-[6px] text-[13.5px]! font-medium! text-brand-text underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" onClick={onRetry} type="button">
            <RotateCcw aria-hidden className="size-[14px]" /> {t("card.error.retry")}
          </button>
        </div>
      );
  }
}

"use client";

import { Hourglass } from "lucide-react";
import { useCountdown } from "@/hooks/use-card-maker";
import { useT } from "@/i18n/i18n";

/**
 * Reading X is busy: the card waits its turn and starts by itself when the countdown ends.
 * The parent keys this per wait, so each wait counts down from its own start.
 */
export function CardQueue({ id, username, seconds, onPickInterests }: { id?: string; username: string; seconds: number; onPickInterests: () => void }) {
  const t = useT();
  const left = useCountdown(seconds);
  return (
    <div className="mt-[14px] w-full max-w-[460px] rounded-[18px] bg-white/85 px-[18px] py-[16px] text-left shadow-[0_0_0_1px_rgb(40_30_60/.07)]" id={id} role="status">
      <div className="flex items-start gap-[12px]">
        <span aria-hidden className="mt-[2px] grid size-[34px] shrink-0 place-items-center rounded-full bg-[#f4f1fd] text-brand-text">
          <Hourglass className="size-[16px] animate-[spin_3s_ease-in-out_infinite] motion-reduce:animate-none" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-medium tracking-[-.02em] text-valley-ink">{t("card.queue.title")}</p>
          <p className="mt-[4px] text-pretty text-[14px] leading-[1.6] text-valley-muted">{t("card.queue.body", { username })}</p>
        </div>
        <p aria-hidden className="shrink-0 font-money text-[22px] font-semibold tabular-nums leading-none text-valley-ink">{t("card.queue.seconds", { count: left })}</p>
      </div>
      {/* Read once, not every second: the live countdown above is hidden from screen readers. */}
      <p className="sr-only">{t("card.queue.startsIn", { count: seconds })}</p>
      <div aria-hidden className="mt-[14px] h-[3px] overflow-hidden rounded-full bg-[#ece7f6]">
        <span className="block h-full rounded-full bg-brand-text transition-[width] duration-1000 ease-linear motion-reduce:transition-none" style={{ width: `${((seconds - left) / seconds) * 100}%` }} />
      </div>
      <button
        className="mt-[12px] inline-flex min-h-[36px] items-center text-[13.5px]! font-medium! text-brand-text underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        onClick={onPickInterests}
        type="button"
      >
        {t("card.queue.pickInterests")}
      </button>
    </div>
  );
}

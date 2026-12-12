"use client";

import { useMeanwhile } from "@/hooks/use-card-meanwhile";
import { useT } from "@/i18n/i18n";

/** While a card is made: one line at a time from the wall's newest cards. Nothing when there are none. */
export function CardMeanwhile() {
  const t = useT();
  const line = useMeanwhile();
  if (!line) return null;
  return (
    <div className="mt-[18px] w-full max-w-[340px] text-left">
      <p className="font-mono text-[10px] uppercase tracking-[.1em] text-[#969083]">{t("card.meanwhile.kicker")}</p>
      <p className="mt-[4px] truncate text-[14px] text-valley-ink animate-[meanwhile-in_.5s_ease-out] motion-reduce:animate-none" key={line.id}>
        {t("card.meanwhile.line", { username: line.username, tickers: line.tickers })}
      </p>
    </div>
  );
}

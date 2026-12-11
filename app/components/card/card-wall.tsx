"use client";

import { ArrowRight, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useCardWall } from "@/hooks/queries/x-card";
import { useT } from "@/i18n/i18n";
import { CARD_OPT_OUT_PATH, cardPath } from "@/lib/x-card";
import { CardButton, cardHeading, cardSecondaryLink } from "./card-button";
import { TradingCard } from "./trading-card";

const grid = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] gap-x-[28px] gap-y-[36px]";
const box = "mx-auto w-full max-w-[460px] rounded-[18px] bg-white/85 px-[18px] py-[16px] text-left shadow-[0_0_0_1px_rgb(40_30_60/.07)]";
const quietLink = "inline-flex min-h-[36px] items-center gap-[6px] text-[13.5px] text-valley-muted underline-offset-4 hover:text-valley-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** The public wall: every posts card, newest first, a page at a time. */
export function CardWall() {
  const t = useT();
  const wall = useCardWall();
  const { cards, total } = wall;

  return (
    <div>
      <header className="mx-auto max-w-[720px] text-center">
        <h1 className={cardHeading}>
          {total === undefined ? t("card.wall.headingPlain") : t("card.wall.heading", { count: total })}
          <span className="block text-valley-muted">{t("card.wall.headingAccent")}</span>
        </h1>
        <p className="mx-auto mt-[18px] max-w-[500px] text-pretty text-[16px] leading-[1.6] text-[#474139] at-most-767:text-[15px]">{t("card.wall.intro")}</p>
      </header>

      <div className="mt-[48px] at-most-767:mt-[32px]">
        {wall.isPending ? (
          <div aria-busy="true" className={grid}>
            <p className="sr-only" role="status">{t("card.wall.loading")}</p>
            {Array.from({ length: 6 }, (_, index) => (
              <div aria-hidden className="mx-auto aspect-[5/7] w-full max-w-[380px] animate-pulse rounded-[30px] bg-[#ece8e1] motion-reduce:animate-none" key={index} />
            ))}
          </div>
        ) : wall.isError && cards.length === 0 ? (
          <div className={box} role="status">
            <p className="text-[15px] font-medium tracking-[-.02em] text-valley-ink">{t("card.wall.failedTitle")}</p>
            <p className="mt-[4px] text-pretty text-[14px] leading-[1.6] text-valley-muted">{t("card.wall.failedBody")}</p>
            <button className={`${quietLink} mt-[8px] font-medium! text-brand-text!`} onClick={() => void wall.refetch()} type="button">
              <RotateCcw aria-hidden className="size-[14px]" /> {t("card.error.retry")}
            </button>
          </div>
        ) : cards.length === 0 ? (
          <div className="mx-auto max-w-[460px] text-center" role="status">
            <p className="text-[18px] font-medium tracking-[-.02em] text-valley-ink">{t("card.wall.emptyTitle")}</p>
            <p className="mt-[6px] text-pretty text-[14.5px] leading-[1.6] text-valley-muted">{t("card.wall.emptyBody")}</p>
            <Link className={`${cardSecondaryLink} mt-[18px]`} href="/card">
              {t("card.wall.makeFirst")} <ArrowRight aria-hidden className="size-[15px]" />
            </Link>
          </div>
        ) : (
          <>
            <ul aria-label={t("card.wall.listLabel")} className={grid}>
              {cards.map((card) => (
                <li className="min-w-0" key={card.id}>
                  <Link
                    aria-label={t("card.wall.open", { username: card.username })}
                    className="block rounded-[30px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus"
                    href={cardPath(card.id)}
                  >
                    <TradingCard card={card} className="mx-auto" />
                  </Link>
                </li>
              ))}
            </ul>
            <div className="mt-[40px] flex flex-col items-center gap-[10px]">
              {wall.hasNextPage ? (
                <CardButton busy={wall.isFetchingNextPage} onClick={() => void wall.fetchNextPage()}>
                  {t("card.wall.showMore")}
                </CardButton>
              ) : null}
              {wall.isFetchNextPageError ? <p className="text-[13.5px] text-[#9a3b2b]" role="alert">{t("card.wall.moreFailed")}</p> : null}
            </div>
          </>
        )}
      </div>

      <p className="mt-[56px] text-center">
        <Link className={quietLink} href={CARD_OPT_OUT_PATH}>
          {t("card.wall.optOut")} <ArrowRight aria-hidden className="size-[14px]" />
        </Link>
      </p>
    </div>
  );
}

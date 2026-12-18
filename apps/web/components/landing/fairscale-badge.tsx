import Image from "next/image";
import { Star } from "lucide-react";
import { useTranslations } from "next-intl";
import { FairScaleMark } from "@/components/brand/fairscale-mark";
import { FAIRSCORE_MAX, fairScaleReviewsUrl, type FairScaleSummary } from "@/lib/fairwidget";

const RING_RADIUS = 14;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

function Stars({ rating }: { rating: number }) {
  return (
    <span className="flex gap-[2px]">
      {[0, 1, 2, 3, 4].map((index) => {
        const fill = Math.min(Math.max(rating - index, 0), 1);
        return (
          <span className="relative size-[12px]" key={index}>
            <Star className="absolute inset-0 size-full text-white/25" fill="currentColor" strokeWidth={0} />
            {fill > 0 ? (
              <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star className="size-[12px] text-valley-sun" fill="currentColor" strokeWidth={0} />
              </span>
            ) : null}
          </span>
        );
      })}
    </span>
  );
}

/**
 * Oren's FairScale score and rating in one small capsule, after FairScale's micro badge.
 * Without FairScale's numbers it is a plain link to the reviews further down the page.
 */
export function FairScaleBadge({ summary }: { summary?: FairScaleSummary }) {
  const t = useTranslations("landing");
  if (!summary) {
    return <a className="landing-market-link" href="#fairwidget"><FairScaleMark /> {t("reviewsLink")}</a>;
  }
  const filled = (Math.min(summary.score, FAIRSCORE_MAX) / FAIRSCORE_MAX) * RING_LENGTH;
  return (
    <div className="flex h-[46px] w-fit items-center overflow-hidden rounded-full bg-paper-900 shadow-soft ring-1 ring-black/10">
      <a
        aria-label={t("reviewsBadge", { score: summary.score, rating: summary.rating })}
        className="flex h-full items-center gap-[12px] rounded-l-full pr-[14px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--focus)"
        href="#fairwidget"
      >
        <span aria-hidden className="grid h-full place-items-center bg-paper-50 pl-[5px] pr-[7px]">
          <span className="relative grid size-[38px] place-items-center">
            <svg className="absolute inset-0 -rotate-90" viewBox="0 0 32 32">
              <circle className="stroke-paper-200" cx="16" cy="16" fill="none" r={RING_RADIUS} strokeWidth="2" />
              <circle className="stroke-brand" cx="16" cy="16" fill="none" r={RING_RADIUS} strokeDasharray={`${filled} ${RING_LENGTH}`} strokeLinecap="round" strokeWidth="2" />
            </svg>
            <span className="font-money text-[13px] font-medium tabular-nums text-paper-800">{summary.score}</span>
          </span>
        </span>
        <span aria-hidden className="flex flex-col gap-[4px] whitespace-nowrap text-[13px] leading-none text-white/80">
          <span>{t.rich("reviewsRated", { rating: summary.rating, num: (chunks) => <span className="font-money font-medium text-white">{chunks}</span> })}</span>
          <Stars rating={summary.rating} />
        </span>
      </a>
      <a
        className="grid h-[30px] place-items-center whitespace-nowrap rounded-full bg-white px-[13px] text-[13px] font-medium text-paper-900 transition-colors duration-200 hover:bg-paper-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white at-most-480:hidden"
        href={fairScaleReviewsUrl}
        rel="noopener noreferrer"
        target="_blank"
      >
        {t("reviewsWrite")}
      </a>
      <Image alt="" aria-hidden className="ml-[11px] mr-[16px] h-[17px] w-auto" height={20} src="/brand/fairscale.svg" unoptimized width={14} />
    </div>
  );
}

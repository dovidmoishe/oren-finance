"use client";

import { ArrowUpRight } from "lucide-react";
import { FairScaleMark } from "@/components/brand/fairscale-mark";
import { useT } from "@/i18n/i18n";
import { fairScaleReviewsUrl } from "@/lib/fairwidget";

export function ReviewOrenLink({ row = false }: { row?: boolean }) {
  const t = useT();
  return (
    <a
      href={fairScaleReviewsUrl}
      target="_blank"
      rel="noopener noreferrer"
      className={`group/reviews flex items-center text-sm font-medium focus-visible:outline-2 focus-visible:outline-focus ${
        row
          ? "w-full gap-3 border-t border-border px-5 py-4 text-foreground transition-colors hover:bg-panel-subtle focus-visible:-outline-offset-2"
          : "min-h-9 w-fit gap-2 text-brand-text hover:underline focus-visible:outline-offset-4 pointer-coarse:min-h-11"
      }`}
    >
      <FairScaleMark large={row} />
      {t("settings.reviewOren")}
      <ArrowUpRight aria-hidden size={row ? 18 : 16} className="ml-auto shrink-0 text-muted group-hover/reviews:text-foreground" />
    </a>
  );
}

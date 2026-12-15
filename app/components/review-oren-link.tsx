"use client";

import { ArrowUpRight } from "lucide-react";
import { useT } from "@/i18n/i18n";
import { fairScaleReviewsUrl } from "@/lib/fairwidget";

export function ReviewOrenLink() {
  const t = useT();
  return (
    <a
      href={fairScaleReviewsUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-9 items-center gap-1 text-sm font-medium text-brand-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 pointer-coarse:min-h-11"
    >
      {t("settings.reviewOren")}
      <ArrowUpRight aria-hidden size={16} className="shrink-0" />
    </a>
  );
}

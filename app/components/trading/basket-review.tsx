"use client";

import {
  CircleX as CircleXIcon,
  CircleCheck as CircleCheckIcon,
  Clock as ClockIcon,
  LoaderCircle as LoaderCircleIcon,
  CirclePause as CirclePauseIcon,
  type LucideIcon,
} from "lucide-react";

import { Card, CardContent, CardHeader, cn, formatCurrency, formatNumber } from "@/components/ui";
import type { BasketExecutionProgress, BasketLegStatus, BasketResponse } from "@/types";
import { StockLogo } from "@/components/stock/stock-logo";
import { MarketSessionNotice } from "./market-session-notice";
import { useI18n, type MessageKey } from "@/i18n/i18n";

interface BasketReviewProps {
  basket: BasketResponse;
  progress?: BasketExecutionProgress;
}

const statusCopy: Record<BasketLegStatus, MessageKey> = {
  waiting: "basket.waiting",
  quoting: "basket.quoting",
  awaiting_signature: "basket.awaitingSignature",
  submitted: "basket.submitted",
  confirmed: "basket.complete",
  failed: "basket.failed",
  skipped: "basket.skipped",
};

const statusIcon: Record<BasketLegStatus, LucideIcon> = {
  waiting: ClockIcon,
  quoting: LoaderCircleIcon,
  awaiting_signature: ClockIcon,
  submitted: LoaderCircleIcon,
  confirmed: CircleCheckIcon,
  failed: CircleXIcon,
  skipped: CirclePauseIcon,
};

const statusTone: Record<BasketLegStatus, string> = {
  waiting: "border-border bg-panel-subtle text-muted",
  quoting: "border-warning-border bg-warning-surface text-warning",
  awaiting_signature: "border-warning-border bg-warning-surface text-warning",
  submitted: "border-warning-border bg-warning-surface text-warning",
  confirmed: "border-success-border bg-success-surface text-success",
  failed: "border-error-border bg-error-surface text-error",
  skipped: "border-border bg-panel-subtle text-muted",
};

export function BasketReview({ basket, progress }: BasketReviewProps) {
  const { locale, t } = useI18n();
  const legsByAsset = new Map(progress?.legs.map((leg) => [leg.assetId, leg]));
  const completeCount = progress?.legs.filter((leg) => leg.status === "confirmed").length ?? 0;
  const failedCount = progress?.legs.filter((leg) => leg.status === "failed").length ?? 0;

  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-[0.12em] text-muted">{t("basket.reviewEyebrow")}</p>
            <h2 className="mt-1 font-display text-xl font-semibold">{t("basket.investing", { amount: formatCurrency(basket.totalAmountUsd, locale) })}</h2>
            {basket.thesis ? <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">{basket.thesis}</p> : null}
          </div>
          <div className="rounded-full bg-accent-lavender px-3 py-1 text-xs font-semibold capitalize">
            {basket.riskLabel ?? t("basket.riskPending")}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <MarketSessionNotice session={basket.marketSession} />
        {progress ? (
          <div className="rounded-[18px] border border-border bg-panel-subtle p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="font-semibold">{t("basket.sequential")}</span>
              <span className="font-mono text-xs text-muted">
                {t(failedCount ? "basket.progressFailed" : "basket.progress", { done: completeCount, total: basket.allocations.length, failed: failedCount })}
              </span>
            </div>
            <p className="mt-1 text-xs leading-5 text-muted">
              {t("basket.legNote")}
            </p>
          </div>
        ) : null}

        <div className="space-y-2">
          {basket.allocations.map((allocation) => {
            const leg = legsByAsset.get(allocation.assetId);
            const status = leg?.status ?? "waiting";
            const Icon = statusIcon[status];

            return (
              <article className="rounded-[18px] border border-border p-4" key={allocation.assetId}>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <StockLogo className="size-[30px] shrink-0 rounded-full" name={allocation.ticker} size={30} ticker={allocation.ticker} />
                    <div className="min-w-0">
                      <div className="flex min-w-0 items-center gap-2">
                        <h3 className="truncate font-display text-lg font-semibold">{allocation.ticker}</h3>
                        <span className="shrink-0 rounded-full bg-panel-subtle px-2 py-1 font-mono text-[11px] text-muted">
                          {formatNumber(allocation.weightPercent, locale, 1)}%
                        </span>
                      </div>
                      {allocation.name ? <p className="truncate text-xs text-muted">{allocation.name}</p> : null}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-sm font-semibold">{formatCurrency(allocation.amountUsd, locale)}</p>
                    <div className={cn("mt-2 inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-semibold", statusTone[status])}>
                      <Icon className={status === "quoting" || status === "submitted" ? "animate-spin" : undefined} color="currentColor" size={12} strokeWidth={1.5} />
                      {t(statusCopy[status])}
                    </div>
                  </div>
                </div>

                {allocation.rationale ? <p className="mt-3 text-sm leading-6 text-muted">{allocation.rationale}</p> : null}
                {leg?.quote?.platformFee && leg.quote.platformFee.bps > 0 ? (
                  <p className="mt-3 flex justify-between gap-3 text-xs text-muted">
                    <span>{t("review.orenFee")}</span>
                    <span className="font-mono">{t("review.platformFeeAmount", { percent: formatNumber(leg.quote.platformFee.bps / 100, locale, 2), amount: formatCurrency(Number(leg.quote.platformFee.amountRaw) / 1e6, locale, 6) })}</span>
                  </p>
                ) : null}
                {leg?.error ? <p className="mt-3 rounded-[12px] bg-error-surface p-3 text-xs leading-5 text-error">{leg.error}</p> : null}
              </article>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

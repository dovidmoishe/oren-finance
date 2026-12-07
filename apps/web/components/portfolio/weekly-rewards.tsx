"use client";

import { ExternalLink } from "lucide-react";
import { useLocale } from "next-intl";
import { useOrenAuth } from "@/components/auth/auth-context";
import { Button, formatCurrency, formatDateTime } from "@/components/ui";
import { useClaimWeeklyReward, useWeeklyRewardsQuery } from "@/hooks/queries/rewards";
import { useT } from "@/i18n/i18n";
import type { WeeklyAward, WeeklyRewardsSummary } from "@/services/rewards-service";

/** The signed-in account's weekly stock bonus. Renders nothing while rewards are off. */
export function WeeklyRewards() {
  const { userId, getAccessToken } = useOrenAuth();
  const query = useWeeklyRewardsQuery(userId, getAccessToken);
  const claim = useClaimWeeklyReward(userId, getAccessToken);
  return (
    <WeeklyRewardsCard
      claimError={claim.isError}
      claiming={claim.isPending ? claim.variables : undefined}
      data={query.data}
      loadError={query.isError}
      onClaim={(id) => claim.mutate(id)}
      onRetry={() => {
        claim.reset();
        void query.refetch();
      }}
    />
  );
}

export interface WeeklyRewardsCardProps {
  data: WeeklyRewardsSummary | undefined;
  loadError: boolean;
  claimError: boolean;
  /** The award being claimed, if any. */
  claiming: string | undefined;
  onClaim: (awardId: string) => void;
  onRetry: () => void;
}

export function WeeklyRewardsCard({ data, loadError, claimError, claiming, onClaim, onRetry }: WeeklyRewardsCardProps) {
  const t = useT();
  const locale = useLocale();
  if (data?.enabled === false || (!data && !loadError)) return null;
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const date = (value: string) => formatDateTime(value, locale, timeZone);
  return (
    <section className="rounded-2xl border border-border bg-panel p-5" aria-labelledby="weekly-title">
      <h2 id="weekly-title" className="text-lg font-semibold">
        {t("weekly.title")}
      </h2>
      {data?.current && (
        <>
          <p className="mt-2 text-sm font-medium tabular-nums">
            {t("weekly.progress", {
              // Display only; the server ranks on the exact amount.
              volume: formatCurrency(Number(data.current.volume), locale),
              trades: data.current.trades,
            })}
          </p>
          <p className="mt-1 text-sm text-muted">{t("weekly.rules", { date: date(data.current.endsAt) })}</p>
        </>
      )}
      <ul aria-live="polite">
        {data?.awards.map((award) => (
          <AwardItem award={award} busy={Boolean(claiming)} claiming={claiming === award.id} date={date} key={award.id} onClaim={onClaim} />
        ))}
      </ul>
      {(loadError || claimError) && (
        <p role="alert" className="mt-3 text-sm">
          {t("weekly.error")}{" "}
          <button className="underline" onClick={onRetry} type="button">
            {t("common.retry")}
          </button>
        </p>
      )}
    </section>
  );
}

function AwardItem({
  award,
  busy,
  claiming,
  date,
  onClaim,
}: {
  award: WeeklyAward;
  busy: boolean;
  claiming: boolean;
  date: (value: string) => string;
  onClaim: (awardId: string) => void;
}) {
  const t = useT();
  const detail = {
    available: t("weekly.deadline", { date: date(award.deadline) }),
    paid: t("weekly.paid", { amount: award.amount ?? "—", stock: award.ticker }),
    expired: t("weekly.expired"),
    paused: t("weekly.paused"),
    pending: t("weekly.pending"),
  }[award.status];
  return (
    <li className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm">
      <div>
        <p className="font-medium">{t("weekly.award", { stock: award.ticker })}</p>
        <p className="text-muted">{detail}</p>
      </div>
      {award.status === "available" && (
        <Button variant="primary" className="min-h-11" disabled={busy} onClick={() => onClaim(award.id)}>
          {claiming ? t("weekly.claiming") : t("weekly.claim")}
        </Button>
      )}
      {award.status === "paid" && award.signature && (
        <a
          className="inline-flex min-h-11 items-center gap-1 underline"
          href={`https://explorer.solana.com/tx/${encodeURIComponent(award.signature)}`}
          target="_blank"
          rel="noreferrer"
        >
          {t("weekly.receipt")}
          <ExternalLink size={14} aria-hidden />
        </a>
      )}
    </li>
  );
}

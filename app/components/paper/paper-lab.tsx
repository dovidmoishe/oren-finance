"use client";

import { useMemo, useState } from "react";
import { Clock3Icon, RefreshCwIcon } from "lucide-react";
import { Button, EmptyState, ErrorState, LoadingState, cn, formatDateTime } from "@/components/ui";
import { usePaperBenchmarkQuery } from "@/hooks/queries/paper-lab";
import { useI18n } from "@/i18n/i18n";
import { combinedValue, errorLabel, formatUsdc, isQuietRound, paperFills } from "@/lib/paper-lab";
import { ApiError } from "@/services/api-client";
import type { PaperBenchmarkReport } from "@/types/paper-lab";
import { AgentCard, JournalRound, SummaryTile, agentName, percent, signedUsdc, traderSummary } from "./paper-lab-parts";

const PAGE_SIZE = 48;

export interface PaperLabViewProps {
  report: PaperBenchmarkReport;
  timeZone: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  hideQuiet: boolean;
  onHideQuietChange: (hide: boolean) => void;
  limit: number;
  onShowMore: () => void;
  updatedAt: number | null;
  refreshing: boolean;
  onRefresh: () => void;
}

export function PaperLabView({
  report,
  timeZone,
  selectedId,
  onSelect,
  hideQuiet,
  onHideQuietChange,
  limit,
  onShowMore,
  updatedAt,
  refreshing,
  onRefresh,
}: PaperLabViewProps) {
  const { locale, t } = useI18n();
  const assets = report.assets ?? {};
  const total = combinedValue(report);
  const fills = paperFills(report.accounts);
  const buys = fills.filter((f) => f.side === "buy").length;
  const holdings = report.accounts.flatMap((a) => Object.keys(a.book.positions));
  const selected = report.accounts.find((a) => a.accountId === selectedId) ?? report.accounts[0];
  const rounds = selected ? [...selected.rounds].reverse() : [];
  const visible = hideQuiet ? rounds.filter((round) => !isQuietRound(round)) : rounds;
  const nextReview = report.accounts.map((a) => a.nextCheckAt).filter(Boolean).sort()[0] ?? null;
  const latestScan = report.coverage.at(-1);
  const when = (value: string | number | null | undefined) => formatDateTime(value ?? undefined, locale, timeZone, t("paperLab.notSet"));
  const latestFill = fills[0];
  const shown = Math.min(limit, visible.length);

  return (
    <div className="mx-auto max-w-[1320px] space-y-5 pb-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">{t("paperLab.title")}</h1>
          <p className="mt-1 text-sm text-muted">
            {t("paperLab.headline", { traders: traderSummary(report.accounts, t), experiment: report.experiment, status: report.status })}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted">
          {updatedAt ? <span>{t("paperLab.updated", { time: when(updatedAt) })}</span> : null}
          <Button disabled={refreshing} onClick={onRefresh} size="sm" variant="secondary">
            <RefreshCwIcon aria-hidden="true" className={cn(refreshing && "motion-safe:animate-spin")} size={14} strokeWidth={1.8} />
            {t("paperLab.refresh")}
          </Button>
        </div>
      </div>

      <div className="grid gap-3 @md:grid-cols-2 @4xl:grid-cols-4">
        <SummaryTile
          detail={t("paperLab.startedWith", { amount: formatUsdc(report.totalStartingUsdc, locale, t) })}
          label={t("paperLab.combinedValue")}
          value={total.value === null ? t("paperLab.unpriced", { count: total.unknownAccounts }) : formatUsdc(total.value, locale, t)}
        />
        <SummaryTile
          detail={total.change === null ? undefined : percent(total.change, report.totalStartingUsdc, locale)}
          label={t("paperLab.change")}
          tone={total.change === null ? undefined : total.change < 0 ? "negative" : "positive"}
          value={signedUsdc(total.change, locale, t)}
        />
        <SummaryTile
          detail={holdings.length ? holdings.map((id) => assets[id]?.ticker ?? id).join(", ") : t("paperLab.allAgentsInCash")}
          label={t("paperLab.openHoldings")}
          value={String(holdings.length)}
        />
        <SummaryTile
          detail={
            latestFill
              ? t(latestFill.side === "buy" ? "paperLab.latestBought" : "paperLab.latestSold", {
                  agent: agentName(latestFill.accountId, t),
                  asset: assets[latestFill.asset]?.ticker ?? latestFill.asset,
                })
              : t("paperLab.noneYet")
          }
          label={t("paperLab.simulatedFills")}
          value={t("paperLab.fillCounts", { buys, sells: fills.length - buys })}
        />
      </div>

      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1">
          <Clock3Icon aria-hidden="true" size={13} strokeWidth={1.8} />
          {t("paperLab.nextReview", { time: when(nextReview) })}
        </span>
        <span>{t("paperLab.runs", { start: when(report.startedAt), end: when(report.endsAt) })}</span>
        {latestScan ? <span>{t("paperLab.latestScan", { assets: latestScan.count, time: when(latestScan.at) })}</span> : null}
        {report.deployedCommit ? <span>{t("paperLab.commit", { sha: report.deployedCommit.slice(0, 7) })}</span> : null}
        {report.pollError ? <span className="text-warning">{t("paperLab.worker", { error: errorLabel(report.pollError, t) })}</span> : null}
      </p>

      <div className="grid gap-3 @lg:grid-cols-3 @5xl:grid-cols-5">
        {report.accounts.map((account) => (
          <AgentCard
            account={account}
            assets={assets}
            key={account.accountId}
            onSelect={onSelect}
            selected={account.accountId === selected?.accountId}
            startingUsdc={report.startingUsdcPerAccount}
          />
        ))}
      </div>

      {selected ? (
        <section aria-label={t("paperLab.journal", { agent: agentName(selected.accountId, t) })} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold">{t("paperLab.journal", { agent: agentName(selected.accountId, t) })}</h2>
            <label className="flex items-center gap-2 text-xs text-muted">
              <input
                checked={hideQuiet}
                className="size-4 accent-foreground"
                onChange={(event) => onHideQuietChange(event.target.checked)}
                type="checkbox"
              />
              {t("paperLab.hideQuiet")}
            </label>
          </div>
          {visible.length ? (
            <>
              {visible.slice(0, limit).map((round) => (
                <JournalRound assets={assets} key={`${round.epoch}-${round.at}`} round={round} timeZone={timeZone} />
              ))}
              <p className="text-xs text-muted">
                {hideQuiet
                  ? t("paperLab.showingWithHidden", { shown, total: visible.length, hidden: rounds.length - visible.length })
                  : t("paperLab.showing", { shown, total: visible.length })}
              </p>
              {visible.length > limit ? (
                <Button onClick={onShowMore} size="sm" variant="secondary">
                  {t("paperLab.showOlder")}
                </Button>
              ) : null}
            </>
          ) : (
            <EmptyState description={t("paperLab.emptyDescription")} title={t("paperLab.emptyTitle")} />
          )}
        </section>
      ) : null}
    </div>
  );
}

export function PaperLab() {
  const { t } = useI18n();
  const benchmark = usePaperBenchmarkQuery();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hideQuiet, setHideQuiet] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  // Data loads only in the browser, so times use the viewer's own time zone.
  const timeZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const refresh = () => void benchmark.refetch();
  const failure = benchmark.error;
  const message = failure?.message || t("paperLab.requestFailed");

  if (!benchmark.data) {
    if (failure instanceof ApiError && failure.status === 404)
      return <EmptyState description={t("paperLab.notHereDescription")} title={t("paperLab.notHereTitle")} />;
    if (failure) return <ErrorState description={message} onRetry={refresh} title={t("paperLab.loadFailed")} />;
    return <LoadingState label={t("paperLab.loading")} />;
  }

  return (
    <>
      {failure ? <ErrorState description={message} onRetry={refresh} title={t("paperLab.refreshFailed")} /> : null}
      <PaperLabView
        hideQuiet={hideQuiet}
        limit={limit}
        onHideQuietChange={setHideQuiet}
        onRefresh={refresh}
        onSelect={(id) => {
          setSelectedId(id);
          setLimit(PAGE_SIZE);
        }}
        onShowMore={() => setLimit((value) => value + PAGE_SIZE)}
        refreshing={benchmark.isFetching}
        report={benchmark.data}
        selectedId={selectedId}
        timeZone={timeZone}
        updatedAt={benchmark.dataUpdatedAt || null}
      />
    </>
  );
}

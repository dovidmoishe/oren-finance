"use client";

import Link from "next/link";
import { ChevronRightIcon, CpuIcon, FlaskConicalIcon, ShieldCheckIcon } from "lucide-react";
import { formatDate, formatDateTime } from "@/components/ui";
import { useOrenAuth } from "@/components/auth/auth-context";
import { useStrategiesQuery, useStrategyRunsQuery, useStrategyTestsQuery } from "@/hooks/queries/strategies";
import { useI18n } from "@/i18n/i18n";
import { AUTHOR_LABEL, VERSION_STATUS_LABEL, changePct, formatUsd, signedPct } from "@/lib/strategies";
import { Gate, Pill, Section, StatusPill } from "./parts";

export function StrategiesHome() {
  const { locale, t } = useI18n();
  const auth = useOrenAuth();
  const userId = auth.authenticated ? auth.userId : undefined;
  const strategies = useStrategiesQuery(userId, auth.getAccessToken);
  const runs = useStrategyRunsQuery(userId, auth.getAccessToken);
  const tests = useStrategyTestsQuery(userId, auth.getAccessToken);
  const data = strategies.data && runs.data && tests.data ? { strategies: strategies.data.strategies, runs: runs.data, tests: tests.data } : undefined;
  const error = strategies.error ?? runs.error ?? tests.error;
  const reload = () => {
    void strategies.refetch();
    void runs.refetch();
    void tests.refetch();
  };
  const gate = (
    <Gate auth={auth} loading={strategies.isPending || runs.isPending || tests.isPending} error={error?.message} hasData={!!data} onRetry={reload} />
  );

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6 sm:px-6">
      <header>
        <h1 className="font-display text-3xl font-medium">{t("strategies.title")}</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">{t("strategies.intro")}</p>
      </header>

      {!data ? gate : (
        <>
          <Section title={t("strategies.home.mine")}>
            {!data.strategies.some((s) => s.authorKind !== "oren") && (
              <p className="mb-3 text-sm text-muted">{t("strategies.home.mineEmpty")}</p>
            )}
            <ul className="grid gap-3 sm:grid-cols-2">
              {[...data.strategies]
                .sort((a, b) => Number(a.authorKind === "oren") - Number(b.authorKind === "oren"))
                .map((s) => {
                  const latest = data.tests.find((x) => x.versionId === s.versionId);
                  const runCount = data.runs.filter((r) => r.versionId === s.versionId).length;
                  return (
                    <li key={s.id}>
                      <Link
                        href={`/app/strategies/${s.versionId}`}
                        className="flex h-full flex-col rounded-xl border border-border p-4 transition-colors hover:bg-panel-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20"
                      >
                        <div className="flex items-center gap-2">
                          {s.authorKind === "agent" ? <CpuIcon className="size-4 text-muted" aria-hidden /> : <ShieldCheckIcon className="size-4 text-muted" aria-hidden />}
                          <span className="font-medium">{s.name}</span>
                          <span className="ml-auto"><Pill tone={s.status === "draft" ? "warning" : "muted"}>{t(VERSION_STATUS_LABEL[s.status])}</Pill></span>
                        </div>
                        <p className="mt-2 line-clamp-3 text-sm text-muted">{s.summary}</p>
                        <div className="mt-3 flex items-start gap-1.5 text-xs text-muted">
                          <FlaskConicalIcon className="mt-px size-3.5 shrink-0" aria-hidden />
                          <span className="tabular-nums">
                            {!latest
                              ? t("strategies.home.noTests")
                              : latest.status === "running"
                                ? t("strategies.home.testRunning")
                                : latest.status === "failed" || latest.endUsd === null || latest.buyAndHoldEndUsd === null
                                  ? t("strategies.home.testFailed")
                                  : t("strategies.home.latestTest", {
                                      date: formatDate(latest.createdAt, locale),
                                      end: formatUsd(latest.endUsd, locale),
                                      hold: formatUsd(latest.buyAndHoldEndUsd, locale),
                                    })}
                          </span>
                        </div>
                        <div className="mt-auto flex flex-wrap gap-1.5 pt-3">
                          <Pill>{t(AUTHOR_LABEL[s.authorKind])}</Pill>
                          {s.defaultAssets.length > 0 && <Pill>{s.defaultAssets.slice(0, 4).join(", ")}{s.defaultAssets.length > 4 ? "…" : ""}</Pill>}
                          {runCount > 0 && <Pill tone="positive">{t("strategies.home.runs", { count: runCount })}</Pill>}
                          {s.costPctPerYear !== null && <Pill>{t("strategies.home.costsPill", { pct: s.costPctPerYear.toFixed(2) })}</Pill>}
                          {s.changes.length > 0 && <Pill tone="warning">{t("strategies.home.changesPill", { count: s.changes.length })}</Pill>}
                        </div>
                      </Link>
                    </li>
                  );
                })}
            </ul>
          </Section>
          <Section title={t("strategies.home.yourRuns")}>
            {data.runs.length === 0 ? (
              <p className="text-sm text-muted">{t("strategies.home.noRuns")}</p>
            ) : (
              <ul className="divide-y divide-border">
                {data.runs.map((run) => {
                  const change = changePct(run.valueUsd, run.startingUsd);
                  return (
                    <li key={run.id}>
                      <Link href={`/app/strategies/runs/${run.id}`} className="flex items-center gap-3 py-3 transition-colors hover:text-foreground/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{run.name}</span>
                            <StatusPill status={run.status} />
                            <span className="text-xs text-muted">{run.assets.join(", ")}</span>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-muted">
                            {run.holdReasons[0] ??
                              (run.lastDecisionAt
                                ? t("strategies.home.lastDecision", { time: formatDateTime(run.lastDecisionAt, locale) })
                                : t("strategies.home.waiting"))}
                          </p>
                        </div>
                        <div className="text-right text-sm tabular-nums">
                          <div className="font-medium">{formatUsd(run.valueUsd, locale)}</div>
                          {change !== null && <div className="text-xs text-muted">{t("strategies.home.changeOnPaper", { change: signedPct(change) })}</div>}
                        </div>
                        <ChevronRightIcon className="size-4 text-muted" aria-hidden />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

        </>
      )}
    </div>
  );
}

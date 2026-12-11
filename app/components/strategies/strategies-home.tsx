"use client";

import Link from "next/link";
import { ChevronRightIcon } from "lucide-react";
import { formatDate, formatDateTime } from "@/components/ui";
import { useOrenAuth } from "@/components/auth/auth-context";
import { useStrategiesQuery, useStrategyRunsQuery, useStrategyTestsQuery } from "@/hooks/queries/strategies";
import { useI18n } from "@/i18n/i18n";
import { VERSION_STATUS_LABEL, changePct, formatUsd, signedPct, type RunSummary, type StrategySummary, type StrategyTestView } from "@/lib/strategies";
import { agentHref, playbookHref } from "@/lib/agent-routes";
import { Gate, Pill, Section, StatusPill } from "./parts";

export function StrategiesHome() {
  const { locale, t } = useI18n();
  const auth = useOrenAuth();
  const userId = auth.authenticated ? auth.userId : undefined;
  const strategies = useStrategiesQuery(userId, auth.getAccessToken);
  const runs = useStrategyRunsQuery(userId, auth.getAccessToken);
  const tests = useStrategyTestsQuery(userId, auth.getAccessToken);
  const data = strategies.data && runs.data && tests.data ? { strategies: strategies.data.strategies, runs: runs.data, tests: tests.data } : undefined;
  const mine = data?.strategies.filter((s) => s.authorKind !== "oren") ?? [];
  const builtIn = data?.strategies.filter((s) => s.authorKind === "oren") ?? [];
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
            {mine.length === 0 ? (
              <p className="text-sm text-muted">{t("strategies.home.mineEmpty")}</p>
            ) : (
              <StrategyList items={mine} runs={data.runs} tests={data.tests} />
            )}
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
                      <Link href={agentHref(run.id)} className="flex items-center gap-3 py-3 transition-colors hover:text-foreground/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20">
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
          {builtIn.length > 0 && (
            <Section title={t("strategies.home.available")}>
              <StrategyList items={builtIn} runs={data.runs} tests={data.tests} />
            </Section>
          )}

        </>
      )}
    </div>
  );
}

/** One row per strategy: name and status, what it does, its assets and where it stands. */
function StrategyList({ items, runs, tests }: { items: StrategySummary[]; runs: RunSummary[]; tests: StrategyTestView[] }) {
  const { locale, t } = useI18n();
  return (
    <ul className="divide-y divide-border">
      {items.map((s) => {
        const latest = tests.find((x) => x.versionId === s.versionId);
        const runCount = runs.filter((r) => r.versionId === s.versionId && r.status !== "ended").length;
        const standing = runCount > 0
          ? t("strategies.home.runs", { count: runCount })
          : !latest
            ? t("strategies.home.noTests")
            : latest.status === "running"
              ? t("strategies.home.testRunning")
              : latest.status === "failed" || latest.endUsd === null || latest.buyAndHoldEndUsd === null
                ? t("strategies.home.testFailed")
                : t("strategies.home.latestTest", { date: formatDate(latest.createdAt, locale), end: formatUsd(latest.endUsd, locale), hold: formatUsd(latest.buyAndHoldEndUsd, locale) });
        return (
          <li key={s.id}>
            <Link
              href={playbookHref(s.versionId)}
              className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-3.5 transition-colors hover:bg-panel-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{s.name}</span>
                  {s.status === "draft" && <Pill tone="warning">{t(VERSION_STATUS_LABEL[s.status])}</Pill>}
                </div>
                <p className="mt-0.5 line-clamp-1 text-sm text-muted">{s.summary}</p>
                <p className="mt-1 truncate text-xs text-muted tabular-nums">
                  {s.defaultAssets.slice(0, 6).join(" · ")}{s.defaultAssets.length > 6 ? " …" : ""}
                  {s.defaultAssets.length > 0 ? " — " : ""}
                  {standing}
                </p>
              </div>
              <ChevronRightIcon className="size-4 shrink-0 text-muted" aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

"use client";

import { useCallback } from "react";
import Link from "next/link";
import { ChevronRightIcon, CpuIcon, ShieldCheckIcon } from "lucide-react";
import { formatDateTime } from "@/components/ui";
import { useI18n } from "@/i18n/i18n";
import { AUTHOR_LABEL, changePct, formatUsd } from "@/lib/strategies";
import { listRuns, listStrategies } from "@/services/strategies-api";
import { Gate, Pill, Section, StatusPill, useSignedInLoad } from "./parts";

export function StrategiesHome() {
  const { locale } = useI18n();
  const load = useCallback(
    async (token: () => Promise<string | null>, signal: AbortSignal) => {
      const [s, r] = await Promise.all([listStrategies(token, signal), listRuns(token, signal)]);
      return { strategies: s.strategies, runs: r.runs };
    },
    [],
  );
  const { data, error, loading, reload, auth } = useSignedInLoad(load);
  const gate = <Gate auth={auth} loading={loading} error={error} hasData={!!data} onRetry={reload} />;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6 sm:px-6">
      <header>
        <h1 className="font-display text-3xl font-medium">Strategies</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          A strategy is a set of rules the agent follows. Every one passed Oren&apos;s checks on history since 2000. Start it on paper money with your own limits, and every trade comes with the rule behind it.
        </p>
      </header>

      {!data ? gate : (
        <>
          <Section title="Your paper runs">
            {data.runs.length === 0 ? (
              <p className="text-sm text-muted">No runs yet. Pick a strategy below to start one on paper.</p>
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
                            {run.holdReasons[0] ?? (run.lastDecisionAt ? `Last decision ${formatDateTime(run.lastDecisionAt, locale)}` : "Waits for the next market session")}
                          </p>
                        </div>
                        <div className="text-right text-sm tabular-nums">
                          <div className="font-medium">{formatUsd(run.valueUsd, locale)}</div>
                          {change !== null && <div className="text-xs text-muted">{change >= 0 ? "+" : "−"}{Math.abs(change).toFixed(2)}% on paper</div>}
                        </div>
                        <ChevronRightIcon className="size-4 text-muted" aria-hidden />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

          <Section title="Strategies you can run">
            <ul className="grid gap-3 sm:grid-cols-2">
              {data.strategies.map((s) => (
                <li key={s.id}>
                  <Link
                    href={`/app/strategies/${s.versionId}`}
                    className="flex h-full flex-col rounded-xl border border-border p-4 transition-colors hover:bg-panel-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20"
                  >
                    <div className="flex items-center gap-2">
                      {s.authorKind === "agent" ? <CpuIcon className="size-4 text-muted" aria-hidden /> : <ShieldCheckIcon className="size-4 text-muted" aria-hidden />}
                      <span className="font-medium">{s.name}</span>
                    </div>
                    <p className="mt-2 line-clamp-3 text-sm text-muted">{s.summary}</p>
                    <div className="mt-auto flex flex-wrap gap-1.5 pt-3">
                      <Pill>{AUTHOR_LABEL[s.authorKind]}</Pill>
                      {s.defaultAssets.length > 0 && <Pill>{s.defaultAssets.slice(0, 4).join(", ")}{s.defaultAssets.length > 4 ? "…" : ""}</Pill>}
                      {s.costPctPerYear !== null && <Pill>{s.costPctPerYear.toFixed(2)}% a year in costs</Pill>}
                      {s.changes.length > 0 && <Pill tone="warning">{s.changes.length} change{s.changes.length === 1 ? "" : "s"} from the idea</Pill>}
                      {s.status === "draft" && <Pill tone="warning">Not checked yet</Pill>}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        </>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeftIcon,
  BanIcon,
  CheckCircle2Icon,
  CircleIcon,
  PauseIcon,
  PlayIcon,
  RefreshCwIcon,
  SquareIcon,
} from "lucide-react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { Button, cn, formatDateTime } from "@/components/ui";
import {
  useActOnFinding,
  useChangeStrategyRun,
  useRunFindingsQuery,
  useStrategiesQuery,
  useStrategyRunQuery,
  type RunChange,
} from "@/hooks/queries/strategies";
import { useI18n } from "@/i18n/i18n";
import {
  EVENT_LABEL,
  changePct,
  checkReading,
  costsLastYear,
  formatUsd,
  signedPct,
  type ParamValue,
  type RunEventType,
  type RunLimits,
} from "@/lib/strategies";
import {
  FormErrors,
  Gate,
  LimitsForm,
  ParamsForm,
  Pill,
  RulesCardView,
  Section,
  StatusPill,
  limitErrors,
  paramErrors,
} from "./parts";
import { RunFindings } from "./run-findings";
import { AGENTS_HOME } from "@/lib/agent-routes";

const EVENT_TONE: Partial<Record<RunEventType, "positive" | "negative" | "warning" | "muted">> = {
  fill: "positive",
  skip: "warning",
  hold: "negative",
  decision: "muted",
};

export function StrategyRun({ runId }: { runId: string }) {
  const { locale, t } = useI18n();
  const auth = useOrenAuth();
  const userId = auth.authenticated ? auth.userId : undefined;
  const runQuery = useStrategyRunQuery(userId, runId, auth.getAccessToken);
  const strategies = useStrategiesQuery(userId, auth.getAccessToken);
  const change = useChangeStrategyRun(userId, runId, auth.getAccessToken);
  const findings = useRunFindingsQuery(userId, runId, auth.getAccessToken);
  const findingAction = useActOnFinding(userId, runId, auth.getAccessToken);
  const [editing, setEditing] = useState<null | "params" | "limits">(null);
  const [paramsDraft, setParamsDraft] = useState<Record<string, ParamValue> | null>(null);
  const [limitsDraft, setLimitsDraft] = useState<RunLimits | null>(null);

  const run = runQuery.data;
  const maxCostBudgetPct = strategies.data?.maxCostBudgetPct;
  const reload = () => {
    void runQuery.refetch();
    void strategies.refetch();
  };
  if (!run || maxCostBudgetPct === undefined) {
    const error = runQuery.error ?? strategies.error;
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
        <Gate auth={auth} loading={runQuery.isPending || strategies.isPending} error={error?.message} hasData={false} onRetry={reload} />
      </div>
    );
  }
  const loading = runQuery.isFetching;
  const busy = change.isPending;
  const actionError = change.error ? change.error.message || t("strategies.run.actionFailed") : null;
  const ended = run.status === "ended";
  const paused = run.holdReasons.some((r) => r.startsWith("Paused"));
  const stoppedAtLimit = run.holdReasons.some((r) => r.startsWith("Stopped at a limit"));
  const value = run.book?.lastMarkUsd ?? null;
  const starting = run.book?.startingUsd ?? 10_000;
  const changeFromStart = changePct(value, starting);
  const spent = costsLastYear(run.book);
  const params = paramsDraft ?? run.params;
  const limits = limitsDraft ?? run.limits;

  function act(next: RunChange) {
    change.mutate(next, {
      onSuccess: () => {
        setEditing(null);
        setParamsDraft(null);
        setLimitsDraft(null);
      },
    });
  }

  const paramProblems = editing === "params" ? paramErrors(run.paramsSchema, params, t) : [];
  const limitProblems = editing === "limits" ? limitErrors(limits, maxCostBudgetPct, t) : [];
  const targets = run.decision
    ? Object.entries(run.decision.targets)
        .filter(([, w]) => w > 0)
        .map(([a, w]) => `${a} ${Math.round(w * 100)}%`)
        .join(", ")
    : "";

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-6 sm:px-6">
      <div className="flex items-center justify-between gap-3">
        <Link href={AGENTS_HOME} className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
          <ArrowLeftIcon className="size-4" aria-hidden />{t("strategies.title")}
        </Link>
        <Button size="sm" variant="ghost" onClick={reload} disabled={loading} aria-label={t("strategies.run.refresh")}>
          <RefreshCwIcon className={cn("size-4", loading && "animate-spin motion-reduce:animate-none")} aria-hidden />
        </Button>
      </div>

      <section className="rounded-2xl border border-border bg-panel p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-medium">{run.card.name}</h1>
              <StatusPill status={run.status} />
              <Pill>{t("strategies.run.paper")}</Pill>
            </div>
            <p className="mt-1 text-xs text-muted">
              {t("strategies.run.started", { assets: run.assets.join(", "), time: formatDateTime(run.createdAt, locale) })}
            </p>
          </div>
          <div className="text-right tabular-nums">
            <div className="text-2xl font-medium">{formatUsd(value, locale)}</div>
            {changeFromStart !== null && (
              <div className={cn("text-xs", changeFromStart >= 0 ? "text-success" : "text-error")}>
                {t("strategies.run.changeFrom", { change: signedPct(changeFromStart), start: formatUsd(starting, locale) })}
              </div>
            )}
          </div>
        </div>
        {run.holdReasons.length > 0 && (
          <ul className="mt-3 space-y-1 rounded-xl border border-warning-border bg-warning-surface p-3 text-sm">
            {run.holdReasons.map((r) => <li key={r}>{r}</li>)}
          </ul>
        )}
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div><dt className="text-xs text-muted">{t("strategies.run.cash")}</dt><dd className="tabular-nums">{formatUsd(run.book ? Number(run.book.cashUsdcRaw) / 1e6 : null, locale)}</dd></div>
          <div><dt className="text-xs text-muted">{t("strategies.run.peak")}</dt><dd className="tabular-nums">{formatUsd(run.book?.peakUsd, locale)}</dd></div>
          <div><dt className="text-xs text-muted">{t("strategies.run.costs")}</dt>
            <dd className="tabular-nums">
              {t("strategies.run.costsOfBudget", {
                spent: formatUsd(spent, locale),
                budget: formatUsd((run.limits.maxCostPctPerYear / 100) * (value ?? starting), locale),
              })}
            </dd></div>
          <div><dt className="text-xs text-muted">{t("strategies.run.nextStep")}</dt><dd className="tabular-nums">{ended ? "—" : run.nextAt ? formatDateTime(run.nextAt, locale) : "—"}</dd></div>
        </dl>
        {run.book && Object.keys(run.book.positions).length > 0 && (
          <p className="mt-3 text-xs text-muted">{t("strategies.run.holding", { assets: Object.keys(run.book.positions).join(", ") })}</p>
        )}
        {!ended && (
          <div className="mt-4 flex flex-wrap gap-2">
            {paused ? (
              <Button size="sm" variant="primary" disabled={busy} onClick={() => act({ kind: "resume" })}>
                <PlayIcon className="size-4" aria-hidden />{t("strategies.run.resume")}
              </Button>
            ) : (
              <Button size="sm" disabled={busy} onClick={() => act({ kind: "pause" })}>
                <PauseIcon className="size-4" aria-hidden />{t("strategies.run.pause")}
              </Button>
            )}
            <Button size="sm" disabled={busy} onClick={() => setEditing(editing === "params" ? null : "params")}>{t("strategies.run.changeSettings")}</Button>
            <Button size="sm" variant={stoppedAtLimit ? "primary" : "secondary"} disabled={busy} onClick={() => setEditing(editing === "limits" ? null : "limits")}>
              {stoppedAtLimit ? t("strategies.run.setNewLimits") : t("strategies.run.changeLimits")}
            </Button>
            <Button size="sm" variant="danger" disabled={busy}
              onClick={() => { if (window.confirm(t("strategies.run.endConfirm"))) act({ kind: "end" }); }}>
              <SquareIcon className="size-4" aria-hidden />{t("strategies.run.end")}
            </Button>
          </div>
        )}
        {actionError && <div className="mt-3"><FormErrors errors={[actionError]} /></div>}
      </section>

      {editing === "params" && (
        <Section title={t("strategies.run.changeSettings")}>
          <ParamsForm schema={run.paramsSchema} value={params} assets={run.assets} onChange={setParamsDraft} disabled={busy} />
          <div className="mt-3 space-y-2">
            <FormErrors errors={paramProblems} />
            <Button size="sm" variant="primary" disabled={busy || paramProblems.length > 0}
              onClick={() => act({ kind: "params", params })}>{t("strategies.run.saveSettings")}</Button>
            <p className="text-xs text-muted">{t("strategies.run.settingsNext")}</p>
          </div>
        </Section>
      )}

      {editing === "limits" && (
        <Section title={stoppedAtLimit ? t("strategies.run.setNewLimits") : t("strategies.run.changeLimits")}>
          <LimitsForm value={limits} maxCostBudgetPct={maxCostBudgetPct} onChange={setLimitsDraft} disabled={busy} />
          <div className="mt-3 space-y-2">
            <FormErrors errors={limitProblems} />
            <Button size="sm" variant="primary" disabled={busy || limitProblems.length > 0}
              onClick={() => act({ kind: "limits", limits })}>{t("strategies.run.approveLimits")}</Button>
            {stoppedAtLimit && <p className="text-xs text-muted">{t("strategies.run.liftsStop")}</p>}
          </div>
        </Section>
      )}

      <RunFindings
        findings={findings.data}
        loading={findings.isPending}
        busyId={findingAction.isPending ? (findingAction.variables?.findingId ?? null) : null}
        error={findingAction.error ? findingAction.error.message || t("strategies.run.actionFailed") : null}
        ended={ended}
        onAct={(findingId, action) => findingAction.mutate({ findingId, action })}
      />

      <Section title={t("strategies.run.latestDecision")} aside={run.decision ? <span className="text-xs text-muted">{formatDateTime(run.decision.at, locale)}</span> : null}>
        {run.decision ? (
          <div className="space-y-3">
            <p className="text-sm">{targets ? t("strategies.run.targets", { targets }) : t("strategies.run.targetsCash")}</p>
            <ul className="space-y-1.5">
              {run.decision.checks.map((c) => (
                <li key={c.id} className="flex items-start gap-2 text-sm">
                  {c.pass ? <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-success" aria-label={t("strategies.run.met")} /> : <CircleIcon className="mt-0.5 size-4 shrink-0 text-muted" aria-label={t("strategies.run.notMet")} />}
                  <span>{c.label}{checkReading(c, locale, t) && <span className="text-muted"> · {checkReading(c, locale, t)}</span>}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-sm text-muted">{t("strategies.run.decidesDaily")}</p>
        )}
      </Section>

      <Section title={t("strategies.run.whatHappened")}>
        {run.events.length === 0 ? (
          <p className="text-sm text-muted">{t("strategies.run.nothingYet")}</p>
        ) : (
          <ol className="space-y-3">
            {run.events.map((e) => (
              <li key={e.id} className="flex gap-3">
                <div className="w-20 shrink-0 pt-0.5">
                  <Pill tone={EVENT_TONE[e.type] ?? "muted"}>{e.type === "hold" ? <BanIcon className="size-3" aria-hidden /> : null}{t(EVENT_LABEL[e.type])}</Pill>
                </div>
                <div className="min-w-0">
                  <p className="text-sm">{e.explanation}</p>
                  <p className="mt-0.5 text-[11px] text-muted">{formatDateTime(e.at, locale)}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Section>

      <Section title={t("strategies.run.limits")}>
        <ul className="space-y-1 text-sm">{run.limitLines.map((l) => <li key={l}>{l}</li>)}</ul>
      </Section>

      <Section title={t("strategies.run.howItWorks")}>
        <RulesCardView card={run.card} costBudgetPct={run.limits.maxCostPctPerYear} />
      </Section>
    </div>
  );
}

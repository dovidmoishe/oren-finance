"use client";

import { useCallback, useState } from "react";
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
import { Button, cn, formatDateTime } from "@/components/ui";
import { useI18n } from "@/i18n/i18n";
import {
  changePct,
  checkReading,
  costsLastYear,
  formatUsd,
  type ParamValue,
  type RunEventType,
  type RunLimits,
} from "@/lib/strategies";
import { getRun, listStrategies, runAction, setRunLimits, setRunParams } from "@/services/strategies-api";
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
  useSignedInLoad,
} from "./parts";

const EVENT_LABEL: Record<RunEventType, string> = {
  created: "Started",
  params: "Settings",
  limits: "Limits",
  hold: "Stopped",
  release: "Resumed",
  decision: "Decision",
  order: "Order",
  fill: "Trade",
  skip: "Skipped",
  summary: "Day",
  ended: "Ended",
};

const EVENT_TONE: Partial<Record<RunEventType, "positive" | "negative" | "warning" | "muted">> = {
  fill: "positive",
  skip: "warning",
  hold: "negative",
  decision: "muted",
};

export function StrategyRun({ runId }: { runId: string }) {
  const { locale } = useI18n();
  const load = useCallback(
    async (token: () => Promise<string | null>, signal: AbortSignal) => {
      const [run, list] = await Promise.all([getRun(token, runId, signal), listStrategies(token, signal)]);
      return { run, maxCostBudgetPct: list.maxCostBudgetPct };
    },
    [runId],
  );
  const { data, error, loading, reload, auth } = useSignedInLoad(load);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [editing, setEditing] = useState<null | "params" | "limits">(null);
  const [paramsDraft, setParamsDraft] = useState<Record<string, ParamValue> | null>(null);
  const [limitsDraft, setLimitsDraft] = useState<RunLimits | null>(null);

  const gate = <Gate auth={auth} loading={loading} error={error} hasData={!!data} onRetry={reload} />;
  if (!data) return <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">{gate}</div>;
  const { run, maxCostBudgetPct } = data;
  const ended = run.status === "ended";
  const paused = run.holdReasons.some((r) => r.startsWith("Paused"));
  const stoppedAtLimit = run.holdReasons.some((r) => r.startsWith("Stopped at a limit"));
  const value = run.book?.lastMarkUsd ?? null;
  const starting = run.book?.startingUsd ?? 10_000;
  const change = changePct(value, starting);
  const spent = costsLastYear(run.book);
  const params = paramsDraft ?? run.params;
  const limits = limitsDraft ?? run.limits;

  async function act(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    setActionError(null);
    try {
      await fn();
      setEditing(null);
      setParamsDraft(null);
      setLimitsDraft(null);
      reload();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "That did not work");
    } finally {
      setBusy(null);
    }
  }

  const paramProblems = editing === "params" ? paramErrors(run.paramsSchema, params) : [];
  const limitProblems = editing === "limits" ? limitErrors(limits, maxCostBudgetPct) : [];

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-6 sm:px-6">
      <div className="flex items-center justify-between gap-3">
        <Link href="/app/strategies" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
          <ArrowLeftIcon className="size-4" aria-hidden />Strategies
        </Link>
        <Button size="sm" variant="ghost" onClick={reload} disabled={loading} aria-label="Refresh">
          <RefreshCwIcon className={cn("size-4", loading && "animate-spin motion-reduce:animate-none")} aria-hidden />
        </Button>
      </div>

      <section className="rounded-2xl border border-border bg-panel p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-medium">{run.card.name}</h1>
              <StatusPill status={run.status} />
              <Pill>Paper</Pill>
            </div>
            <p className="mt-1 text-xs text-muted">{run.assets.join(", ")} · started {formatDateTime(run.createdAt, locale)}</p>
          </div>
          <div className="text-right tabular-nums">
            <div className="text-2xl font-medium">{formatUsd(value, locale)}</div>
            {change !== null && (
              <div className={cn("text-xs", change >= 0 ? "text-success" : "text-error")}>
                {change >= 0 ? "+" : "−"}{Math.abs(change).toFixed(2)}% from {formatUsd(starting, locale)}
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
          <div><dt className="text-xs text-muted">Cash</dt><dd className="tabular-nums">{formatUsd(run.book ? Number(run.book.cashUsdcRaw) / 1e6 : null, locale)}</dd></div>
          <div><dt className="text-xs text-muted">Peak</dt><dd className="tabular-nums">{formatUsd(run.book?.peakUsd, locale)}</dd></div>
          <div><dt className="text-xs text-muted">Trading costs, 12 months</dt><dd className="tabular-nums">{formatUsd(spent, locale)} of {formatUsd((run.limits.maxCostPctPerYear / 100) * (value ?? starting), locale)}</dd></div>
          <div><dt className="text-xs text-muted">Next step</dt><dd className="tabular-nums">{ended ? "—" : run.nextAt ? formatDateTime(run.nextAt, locale) : "—"}</dd></div>
        </dl>
        {run.book && Object.keys(run.book.positions).length > 0 && (
          <p className="mt-3 text-xs text-muted">Holding {Object.keys(run.book.positions).join(", ")}.</p>
        )}
        {!ended && (
          <div className="mt-4 flex flex-wrap gap-2">
            {paused ? (
              <Button size="sm" variant="primary" disabled={!!busy} onClick={() => act("resume", () => runAction(auth.getAccessToken, run.id, "resume"))}>
                <PlayIcon className="size-4" aria-hidden />Resume
              </Button>
            ) : (
              <Button size="sm" disabled={!!busy} onClick={() => act("pause", () => runAction(auth.getAccessToken, run.id, "pause"))}>
                <PauseIcon className="size-4" aria-hidden />Pause
              </Button>
            )}
            <Button size="sm" disabled={!!busy} onClick={() => setEditing(editing === "params" ? null : "params")}>Change settings</Button>
            <Button size="sm" variant={stoppedAtLimit ? "primary" : "secondary"} disabled={!!busy} onClick={() => setEditing(editing === "limits" ? null : "limits")}>
              {stoppedAtLimit ? "Set new limits" : "Change limits"}
            </Button>
            <Button size="sm" variant="danger" disabled={!!busy}
              onClick={() => { if (window.confirm("End this run? It stops for good; its history stays.")) void act("end", () => runAction(auth.getAccessToken, run.id, "end")); }}>
              <SquareIcon className="size-4" aria-hidden />End run
            </Button>
          </div>
        )}
        {actionError && <div className="mt-3"><FormErrors errors={[actionError]} /></div>}
      </section>

      {editing === "params" && (
        <Section title="Change settings">
          <ParamsForm schema={run.paramsSchema} value={params} assets={run.assets} onChange={setParamsDraft} disabled={!!busy} />
          <div className="mt-3 space-y-2">
            <FormErrors errors={paramProblems} />
            <Button size="sm" variant="primary" disabled={!!busy || paramProblems.length > 0}
              onClick={() => act("params", () => setRunParams(auth.getAccessToken, run.id, params))}>Save settings</Button>
            <p className="text-xs text-muted">New settings apply from the next decision.</p>
          </div>
        </Section>
      )}

      {editing === "limits" && (
        <Section title={stoppedAtLimit ? "Set new limits" : "Change limits"}>
          <LimitsForm value={limits} maxCostBudgetPct={maxCostBudgetPct} onChange={setLimitsDraft} disabled={!!busy} />
          <div className="mt-3 space-y-2">
            <FormErrors errors={limitProblems} />
            <Button size="sm" variant="primary" disabled={!!busy || limitProblems.length > 0}
              onClick={() => act("limits", () => setRunLimits(auth.getAccessToken, run.id, limits))}>Approve these limits</Button>
            {stoppedAtLimit && <p className="text-xs text-muted">Approving new limits lifts the stop. If they are still broken, the run stops again at its next step.</p>}
          </div>
        </Section>
      )}

      <Section title="Latest decision" aside={run.decision ? <span className="text-xs text-muted">{formatDateTime(run.decision.at, locale)}</span> : null}>
        {run.decision ? (
          <div className="space-y-3">
            <p className="text-sm">
              Targets{" "}
              {Object.entries(run.decision.targets).filter(([, w]) => w > 0).map(([a, w]) => `${a} ${Math.round(w * 100)}%`).join(", ") || "all cash"}.
            </p>
            <ul className="space-y-1.5">
              {run.decision.checks.map((c) => (
                <li key={c.id} className="flex items-start gap-2 text-sm">
                  {c.pass ? <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-success" aria-label="Met" /> : <CircleIcon className="mt-0.5 size-4 shrink-0 text-muted" aria-label="Not met" />}
                  <span>{c.label}{checkReading(c, locale) && <span className="text-muted"> · {checkReading(c, locale)}</span>}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-sm text-muted">It decides once each trading day, during market hours.</p>
        )}
      </Section>

      <Section title="What happened">
        {run.events.length === 0 ? (
          <p className="text-sm text-muted">Nothing yet.</p>
        ) : (
          <ol className="space-y-3">
            {run.events.map((e) => (
              <li key={e.id} className="flex gap-3">
                <div className="w-20 shrink-0 pt-0.5">
                  <Pill tone={EVENT_TONE[e.type] ?? "muted"}>{e.type === "hold" ? <BanIcon className="size-3" aria-hidden /> : null}{EVENT_LABEL[e.type]}</Pill>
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

      <Section title="Limits">
        <ul className="space-y-1 text-sm">{run.limitLines.map((l) => <li key={l}>{l}</li>)}</ul>
      </Section>

      <Section title="Rules card">
        <RulesCardView card={run.card} costBudgetPct={run.limits.maxCostPctPerYear} />
      </Section>
    </div>
  );
}

"use client";

import { AlertTriangleIcon, CheckIcon, ChevronDownIcon, XIcon } from "lucide-react";
import type { OrenAuth } from "@/components/auth/auth-context";
import { Button, EmptyState, ErrorState, LoadingState, cn } from "@/components/ui";
import { useT, type Translate } from "@/i18n/i18n";
import type { ParamSpec, ParamValue, RulesCard, RunLimits, RunStatus } from "@/lib/strategies";

type Tone = "positive" | "negative" | "warning" | "muted";

const toneClass: Record<Tone, string> = {
  positive: "border-success-border bg-success-surface text-success",
  negative: "border-error-border bg-error-surface text-error",
  warning: "border-warning-border bg-warning-surface text-warning",
  muted: "border-border bg-panel-subtle text-muted",
};

export function Pill({ tone = "muted", children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium", toneClass[tone])}>
      {children}
    </span>
  );
}

export function StatusPill({ status }: { status: RunStatus }) {
  const t = useT();
  if (status === "running") return <Pill tone="positive">{t("strategies.status.running")}</Pill>;
  if (status === "held") return <Pill tone="warning">{t("strategies.status.held")}</Pill>;
  return <Pill>{t("strategies.status.ended")}</Pill>;
}

export function Section({ title, aside, children, className }: { title: string; aside?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border border-border bg-panel p-4 sm:p-5", className)}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A closed-by-default row that opens to show more: its title, a one-line summary and the content. */
export function Disclosure({ title, summary, defaultOpen, children }: { title: string; summary?: React.ReactNode; defaultOpen?: boolean; children: React.ReactNode }) {
  return (
    <details className="group border-t border-border first:border-t-0" open={defaultOpen}>
      <summary className="flex cursor-pointer list-none items-center gap-3 py-3.5 focus-visible:outline-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{title}</span>
          {summary ? <span className="mt-0.5 block truncate text-xs text-muted">{summary}</span> : null}
        </span>
        <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="pb-4">{children}</div>
    </details>
  );
}

/** Sign-in, loading and error states shared by the strategy pages. Returns null when the page can render. */
export function Gate({ auth, loading, error, hasData, onRetry }: {
  auth: Pick<OrenAuth, "ready" | "authenticated" | "open">;
  loading: boolean;
  error?: string;
  hasData: boolean;
  onRetry: () => void;
}) {
  const t = useT();
  if (!auth.ready) return <LoadingState />;
  if (!auth.authenticated)
    return (
      <EmptyState
        title={t("strategies.signInTitle")}
        description={t("strategies.signInDescription")}
        action={<Button onClick={() => auth.open()} variant="primary">{t("common.signIn")}</Button>}
      />
    );
  if (error && !hasData) return <ErrorState title={t("strategies.loadFailed")} description={error} onRetry={onRetry} />;
  if (loading && !hasData) return <LoadingState />;
  return null;
}

const pct = (v: number | null, digits = 0) => (v === null ? "—" : `${v.toFixed(digits)}%`);

/**
 * The rules behind a run, kept short: what it does and trades, how it behaved
 * since 2000 next to holding, one cost note, then the changes from the idea
 * and the daily conditions in closed rows. The run page shows the name above.
 */
export function RulesCardView({ card, costBudgetPct }: { card: RulesCard; costBudgetPct?: number }) {
  const t = useT();
  const b = card.behaviour;
  const overBudget = costBudgetPct !== undefined && b.costPctPerYear !== null && b.costPctPerYear > costBudgetPct;
  const stats = [
    { label: t("strategies.card.worstDrop"), value: pct(b.worstDropPct) },
    { label: t("strategies.card.holdingInstead"), value: pct(b.buyAndHoldWorstDropPct) },
    { label: t("strategies.card.invested"), value: t("strategies.card.investedShare", { pct: pct(b.investedPct) }) },
    { label: t("strategies.card.costs"), value: t("strategies.card.costsPerYear", { pct: pct(b.costPctPerYear, 2) }), warn: overBudget },
  ];
  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          {card.gatesPassed ? <Pill tone="positive"><CheckIcon className="size-3" aria-hidden />{t("strategies.card.passed")}</Pill> : <Pill tone="warning">{t("strategies.card.notChecked")}</Pill>}
        </div>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">{card.summary}</p>
        <ul aria-label={t("strategies.page.assets")} className="mt-3 flex flex-wrap gap-1.5">
          {card.assets.map((a) => <li className="rounded-full bg-panel-subtle px-2.5 py-1 text-xs font-medium" key={a}>{a}</li>)}
        </ul>
      </div>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stats.map((s) => (
          <div className="rounded-xl bg-panel-subtle p-3" key={s.label}>
            <dt className="text-xs text-muted">{s.label}</dt>
            <dd className={cn("mt-1 font-display text-lg font-medium tabular-nums", s.warn && "text-warning")}>{s.value}</dd>
          </div>
        ))}
      </dl>

      {(overBudget || card.warnings.length > 0) && (
        <div className="flex gap-2 rounded-xl border border-warning-border bg-warning-surface px-3 py-2 text-sm text-warning">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="space-y-1">
            {card.warnings.map((w) => <p key={w}>{w}</p>)}
            {overBudget && <p>{t("strategies.card.overBudget", { budget: costBudgetPct })}</p>}
          </div>
        </div>
      )}

      <div>
        {card.changesFromThesis.length > 0 && (
          <Disclosure title={t("strategies.card.changed")} summary={t("strategies.page.changesSummary", { count: card.changesFromThesis.length })}>
            <ul className="list-disc space-y-1.5 pl-5 text-sm">
              {card.changesFromThesis.map((c) => <li key={c}>{c}</li>)}
            </ul>
          </Disclosure>
        )}
        <Disclosure title={t("strategies.page.conditions")} summary={t("strategies.page.conditionsSummary", { count: card.checks.length })}>
          <ul className="space-y-1.5 text-sm">
            {card.checks.map((c) => <li key={c} className="flex gap-2"><span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-foreground/40" />{c}</li>)}
          </ul>
        </Disclosure>
      </div>

      <p className="text-xs text-muted">{t("strategies.card.disclaimer")}</p>
    </div>
  );
}

const field = "w-full rounded-xl border border-border bg-panel px-3 py-2 text-sm tabular-nums outline-none focus-visible:border-foreground/40";

/** One input per param, bounded by its schema. */
export function ParamsForm({ schema, value, assets, onChange, disabled }: {
  schema: Record<string, ParamSpec>;
  value: Record<string, ParamValue>;
  assets: string[];
  onChange: (next: Record<string, ParamValue>) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const entries = Object.entries(schema);
  if (!entries.length) return <p className="text-sm text-muted">{t("strategies.params.none")}</p>;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {entries.map(([name, spec]) => {
        const v = value[name] ?? spec.default;
        const id = `param-${name}`;
        return (
          <label key={name} htmlFor={id} className="block">
            <span className="text-xs text-muted">{spec.label}</span>
            {spec.type === "enum" || spec.type === "asset" ? (
              <select id={id} className={cn(field, "mt-1")} disabled={disabled} value={String(v)} onChange={(e) => onChange({ ...value, [name]: e.target.value })}>
                {(spec.type === "enum" ? spec.options : assets).map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : (
              <>
                <input
                  id={id}
                  className={cn(field, "mt-1")}
                  disabled={disabled}
                  inputMode="decimal"
                  max={spec.max}
                  min={spec.min}
                  step={spec.step ?? (spec.type === "integer" ? 1 : "any")}
                  type="number"
                  value={Number(v)}
                  onChange={(e) => onChange({ ...value, [name]: e.target.value === "" ? spec.min : Number(e.target.value) })}
                />
                <span className="mt-1 block text-[11px] text-muted">
                  {spec.step
                    ? t("strategies.params.rangeWithStep", { min: spec.min, max: spec.max, step: spec.step })
                    : t("strategies.params.range", { min: spec.min, max: spec.max })}
                </span>
              </>
            )}
          </label>
        );
      })}
    </div>
  );
}

/** Errors for params outside their bounds, keyed by param. */
export function paramErrors(schema: Record<string, ParamSpec>, value: Record<string, ParamValue>, t: Translate) {
  const out: string[] = [];
  for (const [name, spec] of Object.entries(schema)) {
    if (spec.type !== "integer" && spec.type !== "number") continue;
    const v = Number(value[name] ?? spec.default);
    if (!Number.isFinite(v) || v < spec.min || v > spec.max) out.push(t("strategies.params.between", { label: spec.label, min: spec.min, max: spec.max }));
    else if (spec.type === "integer" && !Number.isInteger(v)) out.push(t("strategies.params.whole", { label: spec.label }));
  }
  return out;
}

/** The run's limits, edited as plain numbers. The server checks them again before anything trades. */
export function LimitsForm({ value, maxCostBudgetPct, onChange, disabled }: {
  value: RunLimits;
  maxCostBudgetPct: number;
  onChange: (next: RunLimits) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const num = (key: "maxPositionPct" | "maxOrderUsd" | "maxDrawdownPct" | "maxCostPctPerYear", label: string, min: number, max: number, step: number, unit: string) => (
    <label className="block" htmlFor={`limit-${key}`}>
      <span className="text-xs text-muted">{label}</span>
      <div className="mt-1 flex items-center gap-2">
        <input id={`limit-${key}`} className={field} disabled={disabled} inputMode="decimal" max={max} min={min} step={step} type="number" value={value[key]}
          onChange={(e) => onChange({ ...value, [key]: Number(e.target.value) })} />
        <span className="shrink-0 text-xs text-muted">{unit}</span>
      </div>
    </label>
  );
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {num("maxCostPctPerYear", t("strategies.limits.costs"), 0.1, maxCostBudgetPct, 0.1, t("strategies.limits.costsUnit"))}
      {num("maxDrawdownPct", t("strategies.limits.drawdown"), 2, 90, 1, "%")}
      <label className="block" htmlFor="limit-daily">
        <span className="text-xs text-muted">{t("strategies.limits.daily")}</span>
        <div className="mt-1 flex items-center gap-2">
          <input id="limit-daily" className={field} disabled={disabled} inputMode="decimal" min={1} max={50} placeholder={t("strategies.limits.noLimit")} step={1} type="number" value={value.maxDailyLossPct ?? ""}
            onChange={(e) => onChange({ ...value, maxDailyLossPct: e.target.value === "" ? null : Number(e.target.value) })} />
          <span className="shrink-0 text-xs text-muted">%</span>
        </div>
      </label>
      {num("maxPositionPct", t("strategies.limits.position"), 1, 100, 1, "%")}
      {num("maxOrderUsd", t("strategies.limits.order"), 1, 1_000_000, 100, "USD")}
      <label className="block" htmlFor="limit-spread">
        <span className="text-xs text-muted">{t("strategies.limits.spread")}</span>
        <div className="mt-1 flex items-center gap-2">
          <input id="limit-spread" className={field} disabled={disabled} inputMode="decimal" min={0.1} max={5} step={0.05} type="number" value={value.maxRoundTripBps / 100}
            onChange={(e) => onChange({ ...value, maxRoundTripBps: Math.round(Number(e.target.value) * 100) })} />
          <span className="shrink-0 text-xs text-muted">{t("strategies.limits.spreadUnit")}</span>
        </div>
      </label>
    </div>
  );
}

export function limitErrors(l: RunLimits, maxCostBudgetPct: number, t: Translate) {
  const out: string[] = [];
  const range = (v: number, min: number, max: number, label: string) => {
    if (!Number.isFinite(v) || v < min || v > max) out.push(t("strategies.params.between", { label, min, max }));
  };
  range(l.maxCostPctPerYear, 0.1, maxCostBudgetPct, t("strategies.limits.costs"));
  range(l.maxDrawdownPct, 2, 90, t("strategies.limits.drawdownName"));
  if (l.maxDailyLossPct !== null) range(l.maxDailyLossPct, 1, 50, t("strategies.limits.dailyName"));
  range(l.maxPositionPct, 1, 100, t("strategies.limits.positionName"));
  range(l.maxOrderUsd, 1, 1_000_000, t("strategies.limits.orderName"));
  range(l.maxRoundTripBps, 10, 500, t("strategies.limits.spreadName"));
  return out;
}

export function FormErrors({ errors }: { errors: string[] }) {
  if (!errors.length) return null;
  return (
    <ul className="space-y-1" role="alert">
      {errors.map((e) => <li key={e} className="flex gap-1.5 text-xs text-error"><XIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />{e}</li>)}
    </ul>
  );
}

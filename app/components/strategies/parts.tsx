"use client";

import { AlertTriangleIcon, CheckIcon, ChevronDownIcon, PencilLineIcon, XIcon } from "lucide-react";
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
export function Disclosure({ title, summary, children }: { title: string; summary?: React.ReactNode; children: React.ReactNode }) {
  return (
    <details className="group border-t border-border first:border-t-0">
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

/** The card a user approves: what it holds, every condition, the settings, the trade-offs and what changed from the idea. */
export function RulesCardView({ card, costBudgetPct }: { card: RulesCard; costBudgetPct?: number }) {
  const t = useT();
  const b = card.behaviour;
  const overBudget = costBudgetPct !== undefined && b.costPctPerYear !== null && b.costPctPerYear > costBudgetPct;
  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-2xl font-medium">{card.name}</h1>
          {card.gatesPassed ? <Pill tone="positive"><CheckIcon className="size-3" aria-hidden />{t("strategies.card.passed")}</Pill> : <Pill tone="warning">{t("strategies.card.notChecked")}</Pill>}
        </div>
        <p className="mt-2 max-w-2xl text-sm text-muted">{card.summary}</p>
        <p className="mt-1 text-xs text-muted">{t("strategies.card.assets", { assets: card.assets.join(", ") })}</p>
      </div>

      {card.changesFromThesis.length > 0 && (
        <div className="rounded-xl border border-warning-border bg-warning-surface p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-warning"><PencilLineIcon className="size-3.5" aria-hidden />{t("strategies.card.changed")}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {card.changesFromThesis.map((c) => <li key={c}>{c}</li>)}
          </ul>
        </div>
      )}

      <div>
        <p className="text-xs font-semibold text-muted">{t("strategies.card.conditions")}</p>
        <ul className="mt-1.5 space-y-1 text-sm">
          {card.checks.map((c) => <li key={c} className="flex gap-2"><span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-foreground/40" />{c}</li>)}
        </ul>
      </div>

      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div><dt className="text-xs text-muted">{t("strategies.card.worstDrop")}</dt><dd className="font-medium tabular-nums">{pct(b.worstDropPct)}</dd></div>
        <div><dt className="text-xs text-muted">{t("strategies.card.holdingInstead")}</dt><dd className="font-medium tabular-nums">{pct(b.buyAndHoldWorstDropPct)}</dd></div>
        <div><dt className="text-xs text-muted">{t("strategies.card.invested")}</dt><dd className="font-medium tabular-nums">{t("strategies.card.investedShare", { pct: pct(b.investedPct) })}</dd></div>
        <div>
          <dt className="text-xs text-muted">{t("strategies.card.costs")}</dt>
          <dd className={cn("font-medium tabular-nums", overBudget && "text-warning")}>{t("strategies.card.costsPerYear", { pct: pct(b.costPctPerYear, 2) })}</dd>
        </div>
      </dl>
      {overBudget && (
        <p className="text-xs text-warning">{t("strategies.card.overBudget", { budget: costBudgetPct })}</p>
      )}
      <p className="text-xs text-muted">{t("strategies.card.disclaimer")}</p>

      {card.warnings.length > 0 && (
        <ul className="space-y-1">
          {card.warnings.map((w) => (
            <li key={w} className="flex gap-2 text-xs text-warning"><AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />{w}</li>
          ))}
        </ul>
      )}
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

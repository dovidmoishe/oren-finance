"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangleIcon, CheckIcon, PencilLineIcon, XIcon } from "lucide-react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { Button, EmptyState, ErrorState, LoadingState, cn } from "@/components/ui";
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
  if (status === "running") return <Pill tone="positive">Running</Pill>;
  if (status === "held") return <Pill tone="warning">Stopped</Pill>;
  return <Pill>Ended</Pill>;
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

/**
 * Loads data for the signed-in user: waits for sign-in, then calls `load`
 * with the access token getter, and reloads on `reload()`.
 */
export function useSignedInLoad<T>(load: (token: () => Promise<string | null>, signal: AbortSignal) => Promise<T>) {
  const auth = useOrenAuth();
  // Loading is derived: a request is done when its load and revision match the current ones.
  const [state, setState] = useState<{ data?: T; error?: string; load?: unknown; revision?: number }>({});
  const [revision, setRevision] = useState(0);
  const { getAccessToken } = auth;
  useEffect(() => {
    if (!auth.ready || !auth.authenticated) return;
    const controller = new AbortController();
    load(getAccessToken, controller.signal)
      .then((data) => setState({ data, load, revision }))
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        setState((s) => ({ ...s, error: e instanceof Error ? e.message : "Could not load", load, revision }));
      });
    return () => controller.abort();
  }, [auth.ready, auth.authenticated, getAccessToken, load, revision]);
  const reload = useCallback(() => setRevision((r) => r + 1), []);
  const loading = state.load !== load || state.revision !== revision;
  return { data: state.data, error: state.error, loading, reload, auth };
}

/** Sign-in, loading and error states shared by the strategy pages. Returns null when the page can render. */
export function Gate({ auth, loading, error, hasData, onRetry }: {
  auth: ReturnType<typeof useOrenAuth>;
  loading: boolean;
  error?: string;
  hasData: boolean;
  onRetry: () => void;
}) {
  if (!auth.ready) return <LoadingState />;
  if (!auth.authenticated)
    return (
      <EmptyState
        title="Sign in to use strategies"
        description="Strategies run on paper money first, inside limits you set."
        action={<Button onClick={() => auth.open()} variant="primary">Sign in</Button>}
      />
    );
  if (error && !hasData) return <ErrorState title="Could not load" description={error} onRetry={onRetry} />;
  if (loading && !hasData) return <LoadingState />;
  return null;
}

const pct = (v: number | null, digits = 0) => (v === null ? "—" : `${v.toFixed(digits)}%`);

/** The card a user approves: what it holds, every condition, the settings, the trade-offs and what changed from the idea. */
export function RulesCardView({ card, costBudgetPct }: { card: RulesCard; costBudgetPct?: number }) {
  const b = card.behaviour;
  const overBudget = costBudgetPct !== undefined && b.costPctPerYear !== null && b.costPctPerYear > costBudgetPct;
  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-2xl font-medium">{card.name}</h1>
          {card.gatesPassed ? <Pill tone="positive"><CheckIcon className="size-3" aria-hidden />Passed every check</Pill> : <Pill tone="warning">Not checked</Pill>}
        </div>
        <p className="mt-2 max-w-2xl text-sm text-muted">{card.summary}</p>
        <p className="mt-1 text-xs text-muted">Assets: {card.assets.join(", ")}</p>
      </div>

      {card.changesFromThesis.length > 0 && (
        <div className="rounded-xl border border-warning-border bg-warning-surface p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-warning"><PencilLineIcon className="size-3.5" aria-hidden />What it changed from your idea</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {card.changesFromThesis.map((c) => <li key={c}>{c}</li>)}
          </ul>
        </div>
      )}

      <div>
        <p className="text-xs font-semibold text-muted">Every decision reports these conditions</p>
        <ul className="mt-1.5 space-y-1 text-sm">
          {card.checks.map((c) => <li key={c} className="flex gap-2"><span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-foreground/40" />{c}</li>)}
        </ul>
      </div>

      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div><dt className="text-xs text-muted">Worst drop since 2000</dt><dd className="font-medium tabular-nums">{pct(b.worstDropPct)}</dd></div>
        <div><dt className="text-xs text-muted">Holding the assets instead</dt><dd className="font-medium tabular-nums">{pct(b.buyAndHoldWorstDropPct)}</dd></div>
        <div><dt className="text-xs text-muted">Invested</dt><dd className="font-medium tabular-nums">{pct(b.investedPct)} of the time</dd></div>
        <div>
          <dt className="text-xs text-muted">Trading costs</dt>
          <dd className={cn("font-medium tabular-nums", overBudget && "text-warning")}>{pct(b.costPctPerYear, 2)} a year</dd>
        </div>
      </dl>
      {overBudget && (
        <p className="text-xs text-warning">Its backtest spent more on trading than your {costBudgetPct}% budget, so it will skip buys once the budget is used.</p>
      )}
      <p className="text-xs text-muted">Backtests describe how the rules behaved in the past. They are not a promise of returns.</p>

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
  const entries = Object.entries(schema);
  if (!entries.length) return <p className="text-sm text-muted">This strategy has no settings to change.</p>;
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
                <span className="mt-1 block text-[11px] text-muted">{spec.min} to {spec.max}{spec.step ? `, steps of ${spec.step}` : ""}</span>
              </>
            )}
          </label>
        );
      })}
    </div>
  );
}

/** Errors for params outside their bounds, keyed by param. */
export function paramErrors(schema: Record<string, ParamSpec>, value: Record<string, ParamValue>) {
  const out: string[] = [];
  for (const [name, spec] of Object.entries(schema)) {
    if (spec.type !== "integer" && spec.type !== "number") continue;
    const v = Number(value[name] ?? spec.default);
    if (!Number.isFinite(v) || v < spec.min || v > spec.max) out.push(`${spec.label} must be between ${spec.min} and ${spec.max}`);
    else if (spec.type === "integer" && !Number.isInteger(v)) out.push(`${spec.label} must be a whole number`);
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
      {num("maxCostPctPerYear", "Trading costs allowed a year", 0.1, maxCostBudgetPct, 0.1, "% of the money")}
      {num("maxDrawdownPct", "Stop after a fall from the peak of", 2, 90, 1, "%")}
      <label className="block" htmlFor="limit-daily">
        <span className="text-xs text-muted">Stop after a one-day fall of</span>
        <div className="mt-1 flex items-center gap-2">
          <input id="limit-daily" className={field} disabled={disabled} inputMode="decimal" min={1} max={50} placeholder="No limit" step={1} type="number" value={value.maxDailyLossPct ?? ""}
            onChange={(e) => onChange({ ...value, maxDailyLossPct: e.target.value === "" ? null : Number(e.target.value) })} />
          <span className="shrink-0 text-xs text-muted">%</span>
        </div>
      </label>
      {num("maxPositionPct", "Most of the money in one asset", 1, 100, 1, "%")}
      {num("maxOrderUsd", "Largest single buy", 1, 1_000_000, 100, "USD")}
      <label className="block" htmlFor="limit-spread">
        <span className="text-xs text-muted">Widest spread it may pay</span>
        <div className="mt-1 flex items-center gap-2">
          <input id="limit-spread" className={field} disabled={disabled} inputMode="decimal" min={0.1} max={5} step={0.05} type="number" value={value.maxRoundTripBps / 100}
            onChange={(e) => onChange({ ...value, maxRoundTripBps: Math.round(Number(e.target.value) * 100) })} />
          <span className="shrink-0 text-xs text-muted">% round trip</span>
        </div>
      </label>
    </div>
  );
}

export function limitErrors(l: RunLimits, maxCostBudgetPct: number) {
  const out: string[] = [];
  const range = (v: number, min: number, max: number, label: string) => {
    if (!Number.isFinite(v) || v < min || v > max) out.push(`${label} must be between ${min} and ${max}`);
  };
  range(l.maxCostPctPerYear, 0.1, maxCostBudgetPct, "Trading costs allowed a year");
  range(l.maxDrawdownPct, 2, 90, "The fall from the peak");
  if (l.maxDailyLossPct !== null) range(l.maxDailyLossPct, 1, 50, "The one-day fall");
  range(l.maxPositionPct, 1, 100, "The share in one asset");
  range(l.maxOrderUsd, 1, 1_000_000, "The largest buy");
  range(l.maxRoundTripBps, 10, 500, "The widest spread (in basis points)");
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

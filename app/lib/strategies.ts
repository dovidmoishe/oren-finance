import type { MessageKey, Translate } from "@/i18n/i18n";
import { PAPER_LAB_PR } from "./paper-lab";

/**
 * Strategy templates and paper runs. Mirrors `api/types/strategies.ts` and the
 * routes in `api/src/strategies/strategies.controller.ts`.
 */

/** Shown in this pull request's preview, or wherever the flag turns them on. */
export function strategiesEnabled() {
  return (
    process.env.NEXT_PUBLIC_STRATEGIES_ENABLED === "true" ||
    (process.env.NEXT_PUBLIC_DEPLOYMENT_ENV === "preview" &&
      process.env.NEXT_PUBLIC_PREVIEW_PR_NUMBER === PAPER_LAB_PR)
  );
}

export type ParamSpec =
  | { type: "integer" | "number"; label: string; min: number; max: number; default: number; step?: number }
  | { type: "enum"; label: string; options: string[]; default: string }
  | { type: "asset"; label: string; default: string };

export type ParamValue = number | string;

export interface Check {
  id: string;
  label: string;
  value: number | null;
  threshold: number | null;
  pass: boolean;
}

export interface RulesCard {
  name: string;
  summary: string;
  changesFromThesis: string[];
  assets: string[];
  params: { name: string; label: string; value: ParamValue; allowed: string }[];
  checks: string[];
  behaviour: {
    worstDropPct: number | null;
    buyAndHoldWorstDropPct: number | null;
    investedPct: number | null;
    changesPerYear: number | null;
    costPctPerYear: number | null;
  };
  warnings: string[];
  gatesPassed: boolean;
}

export interface RunLimits {
  version: 1;
  allowedAssets: string[];
  maxPositionPct: number;
  maxOrderUsd: number;
  maxDrawdownPct: number;
  maxDailyLossPct: number | null;
  maxCostPctPerYear: number;
  maxRoundTripBps: number;
}

export type VersionStatus = "draft" | "gated" | "paper" | "approved" | "live" | "retired";
export type RunStatus = "running" | "held" | "ended";

export interface StrategySummary {
  id: string;
  slug: string | null;
  name: string;
  summary: string;
  authorKind: "oren" | "user" | "agent";
  thesis: string | null;
  versionId: string;
  version: number;
  status: VersionStatus;
  model: string | null;
  changes: string[];
  costPctPerYear: number | null;
  defaultAssets: string[];
  createdAt: string;
}

export interface StrategiesResponse {
  strategies: StrategySummary[];
  limitLabels: Record<Exclude<keyof RunLimits, "version">, string>;
  maxCostBudgetPct: number;
}

export interface VersionView {
  id: string;
  version: number;
  status: VersionStatus;
  source: string;
  paramsSchema: Record<string, ParamSpec>;
  card: RulesCard;
  defaultAssets: string[];
  defaultLimits: RunLimits;
}

export interface RunSummary {
  id: string;
  name: string;
  version: number;
  mode: "paper" | "live";
  assets: string[];
  status: RunStatus;
  holdReasons: string[];
  valueUsd: number | null;
  startingUsd: number | null;
  lastDecisionAt: string | null;
  createdAt: string;
}

export interface PaperRunBook {
  cashUsdcRaw: string;
  positions: Record<string, { mint: string; quantityRaw: string }>;
  peakUsd: number;
  previousCloseUsd: number | null;
  lastMarkUsd: number | null;
  lastMarkAt: string | null;
  startingUsd?: number;
  costs: { at: string; usd: number }[];
}

export type RunEventType =
  | "created" | "params" | "limits" | "hold" | "release" | "decision" | "order" | "fill" | "skip" | "summary" | "ended";

export interface RunView {
  id: string;
  status: RunStatus;
  holdReasons: string[];
  assets: string[];
  params: Record<string, ParamValue>;
  paramsSchema: Record<string, ParamSpec>;
  limits: RunLimits;
  limitLines: string[];
  book: PaperRunBook | null;
  nextAt: string | null;
  lastDecisionAt: string | null;
  endedAt: string | null;
  createdAt: string;
  card: RulesCard;
  decision: { at: string; targets: Record<string, number>; checks: Check[] } | null;
  events: { id: number; at: string; type: RunEventType; explanation: string }[];
}

export function formatUsd(value: number | null | undefined, locale: string) {
  if (value == null) return "—";
  return new Intl.NumberFormat(locale, { style: "currency", currency: "USD", maximumFractionDigits: Math.abs(value) < 1000 ? 2 : 0 }).format(value);
}

export function changePct(value: number | null | undefined, from: number | null | undefined) {
  if (value == null || !from) return null;
  return (100 * (value - from)) / from;
}

/** A percentage change with its sign, such as "+1.25%" or "−0.40%". */
export function signedPct(change: number) {
  return `${change >= 0 ? "+" : "−"}${Math.abs(change).toFixed(2)}%`;
}

/** A check with its reading, such as "QQQ above its 200-day average (650.99 vs 682.56)". */
export function checkReading(c: Check, locale: string, t: Translate) {
  const n = (v: number) => v.toLocaleString(locale, { maximumFractionDigits: 2 });
  if (c.value === null) return null;
  return c.threshold === null ? n(c.value) : t("strategies.run.reading", { value: n(c.value), threshold: n(c.threshold) });
}

/** Trading costs paid over the last 12 months, in USD. */
export function costsLastYear(book: PaperRunBook | null, now = Date.now()) {
  if (!book) return 0;
  return book.costs.filter((c) => now - Date.parse(c.at) < 365 * 86_400_000).reduce((s, c) => s + c.usd, 0);
}

export const AUTHOR_LABEL: Record<StrategySummary["authorKind"], MessageKey> = {
  oren: "strategies.author.oren",
  agent: "strategies.author.agent",
  user: "strategies.author.user",
};

export const EVENT_LABEL: Record<RunEventType, MessageKey> = {
  created: "strategies.event.created",
  params: "strategies.event.params",
  limits: "strategies.event.limits",
  hold: "strategies.event.hold",
  release: "strategies.event.release",
  decision: "strategies.event.decision",
  order: "strategies.event.order",
  fill: "strategies.event.fill",
  skip: "strategies.event.skip",
  summary: "strategies.event.summary",
  ended: "strategies.event.ended",
};

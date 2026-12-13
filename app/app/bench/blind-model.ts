import type blind from "@/content/bench/blind.json";
import type { StrategyInspection } from "./strategy-inspector";

// Ranking, attempt parsing and formatting for the blind evaluation. Plain
// functions over the published blind.json so they can be tested without rendering.

export type BlindData = typeof blind;
export type BlindRow = BlindData["rows"][number];
export type BlindMetrics = BlindRow["byCost"][number];
type BlindAttempt = BlindRow["attempts"][number];
export type ValidBlindAttempt = Extract<BlindAttempt, { byCost: unknown }>;
export type FailedBlindAttempt = { round: number; title?: string; failure: string };

/** An attempt is either scored or failed; failed ones carry the reason the runner recorded. */
export type BlindAttemptView =
  | { kind: "valid"; attempt: ValidBlindAttempt }
  | { kind: "failed"; attempt: FailedBlindAttempt };

export type Dimension = "overall" | "profit" | "risk" | "consistency" | "reliability";

export const DIMENSIONS = [
  { key: "overall", labelKey: "dimOverall", descKey: "dimOverallDesc" },
  { key: "profit", labelKey: "dimProfit", descKey: "dimProfitDesc" },
  { key: "risk", labelKey: "dimRisk", descKey: "dimRiskDesc" },
  { key: "consistency", labelKey: "dimConsistency", descKey: "dimConsistencyDesc" },
  { key: "reliability", labelKey: "dimReliability", descKey: "dimReliabilityDesc" },
] as const satisfies readonly { key: Dimension; labelKey: string; descKey: string }[];

/** The figures a ranking reads. Any of them may be missing from a regenerated dataset. */
type RankMetrics = {
  score: number | null;
  medianNet: number | null;
  medianDrawdown: number | null;
  beatScoreRate: number | null;
  reliabilityPct: number;
};

/** Higher sorts first. Missing metrics sort last; risk ranks the smallest drawdown first. */
export function sortValue(metrics: RankMetrics, dim: Dimension): number {
  switch (dim) {
    case "overall":
      return metrics.score ?? -Infinity;
    case "profit":
      return metrics.medianNet ?? -Infinity;
    case "risk":
      return metrics.medianDrawdown == null ? -Infinity : -metrics.medianDrawdown;
    case "consistency":
      return metrics.beatScoreRate ?? -Infinity;
    case "reliability":
      return metrics.reliabilityPct;
  }
}

/** A sorted copy of the rows for one cost setting and ranking dimension. */
export function rankRows<Row extends { byCost: readonly RankMetrics[] }>(rows: readonly Row[], cost: number, dim: Dimension): Row[] {
  return rows.slice().sort((a, b) => sortValue(b.byCost[cost], dim) - sortValue(a.byCost[cost], dim));
}

function isValidAttempt(attempt: BlindAttempt): attempt is ValidBlindAttempt {
  return "byCost" in attempt && Array.isArray(attempt.byCost);
}

export function classifyAttempt(attempt: BlindAttempt): BlindAttemptView {
  if (isValidAttempt(attempt)) return { kind: "valid", attempt };
  return {
    kind: "failed",
    attempt: {
      round: attempt.round,
      title: "title" in attempt && typeof attempt.title === "string" ? attempt.title : undefined,
      failure: "failure" in attempt && typeof attempt.failure === "string" ? attempt.failure : "—",
    },
  };
}

/** The strategy inspector's view of one attempt: its last checks and every regime at this cost. */
export function inspectionFor(
  data: Pick<BlindData, "windows" | "equalByCost">,
  modelId: string,
  attempt: ValidBlindAttempt,
  cost: number,
  subtitle: string,
): StrategyInspection {
  const results = attempt.byCost[cost].results;
  const equal = data.equalByCost[cost];
  return {
    modelId,
    title: attempt.title,
    summary: attempt.summary,
    code: attempt.code,
    hash: attempt.hash,
    subtitle,
    checks: (attempt.lastChecks?.at(-1) ?? []).map((c) => ({
      label: c.label,
      pass: c.pass,
      value: c.value,
      threshold: c.threshold,
    })),
    regimes: data.windows.map((w, i) => ({
      index: w.index,
      from: w.from,
      to: w.to,
      regimeLabel: w.regimeLabel,
      net: results[i].net,
      drawdown: results[i].drawdown,
      score: results[i].score,
      equalNet: w.equalByCost[cost].net,
      equity: results[i].equity,
      equalEquity: equal.results[i].equity,
    })),
  };
}

export const fmtSigned = (v: number | null, suffix = "%") =>
  v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(2)}${suffix}`;

/** The low and high ends of a score interval, or null when the model has no scored attempt. */
export function scoreRange(interval: readonly number[] | null): { low: string; high: string } | null {
  if (!interval || interval.length < 2) return null;
  return { low: fmtSigned(interval[0], ""), high: fmtSigned(interval[1], "") };
}

/**
 * What the rank badge says. On the overall view it is the range of places the
 * score intervals allow ("1–7"), because close models are not separated; the
 * other views sort by a single figure and show the plain position.
 */
export function rankLabel(band: readonly number[] | null, dim: Dimension, position: number): string {
  if (dim !== "overall") return String(position);
  if (!band || band.length < 2) return "—";
  return band[0] === band[1] ? String(band[0]) : `${band[0]}–${band[1]}`;
}

export const fmtPct = (v: number | null) => (v == null ? "—" : `${v.toFixed(0)}%`);

/** A drawdown stored as a positive percent, shown as a loss. */
export const fmtDrawdown = (v: number | null, digits = 2) => (v == null ? "—" : `-${v.toFixed(digits)}%`);

export const tone = (v: number | null) =>
  v == null ? "text-muted" : v > 0 ? "text-emerald-700" : v < 0 ? "text-rose-700" : "text-zinc-700";

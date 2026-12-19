// The token usage report from GET /api/admin/dashboard/usage, parsed before
// use. It mirrors apps/api/src/admin/dashboard/token-usage.repository.ts.

import { formatUsd, missingValue, shortId } from "./model";

export interface UsageTotals {
  runs: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  reasoningTokens: number;
  /** Null when a run's cost was not known. */
  costUsd: number | null;
}
export interface UsageAccountRow extends UsageTotals {
  userId: string | null;
  wallet: string | null;
  chatRuns: number;
  lastRunAt: string;
}
export interface UsageModelRow extends UsageTotals {
  model: string;
}
export interface UsageReport {
  totals: UsageTotals & { accounts: number; unattributedRuns: number };
  models: UsageModelRow[];
  rows: UsageAccountRow[];
  page: number;
  hasNext: boolean;
  note: string;
}

export class UsageReportShapeError extends Error {
  constructor(path: string) {
    super(`Unexpected token usage report at ${path}`);
    this.name = "UsageReportShapeError";
  }
}

type Json = Record<string, unknown>;

function object(value: unknown, path: string): Json {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new UsageReportShapeError(path);
  // Checked above: a non-null, non-array object.
  return value as Json;
}
function count(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    throw new UsageReportShapeError(path);
  return value;
}
function text(value: unknown, path: string): string {
  if (typeof value !== "string") throw new UsageReportShapeError(path);
  return value;
}
function maybe<T>(
  value: unknown,
  path: string,
  read: (value: unknown, path: string) => T,
): T | null {
  return value === null ? null : read(value, path);
}
function list(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new UsageReportShapeError(path);
  return value;
}
function totals(row: Json, path: string): UsageTotals {
  return {
    runs: count(row.runs, `${path}.runs`),
    inputTokens: count(row.inputTokens, `${path}.inputTokens`),
    outputTokens: count(row.outputTokens, `${path}.outputTokens`),
    cachedInputTokens: count(row.cachedInputTokens, `${path}.cachedInputTokens`),
    reasoningTokens: count(row.reasoningTokens, `${path}.reasoningTokens`),
    costUsd: maybe(row.costUsd, `${path}.costUsd`, count),
  };
}

export function parseUsageReport(value: unknown): UsageReport {
  const report = object(value, "$");
  const sums = object(report.totals, "$.totals");
  return {
    totals: {
      ...totals(sums, "$.totals"),
      accounts: count(sums.accounts, "$.totals.accounts"),
      unattributedRuns: count(sums.unattributedRuns, "$.totals.unattributedRuns"),
    },
    models: list(report.models, "$.models").map((item, index) => {
      const path = `$.models[${index}]`;
      const row = object(item, path);
      return { model: text(row.model, `${path}.model`), ...totals(row, path) };
    }),
    rows: list(report.rows, "$.rows").map((item, index) => {
      const path = `$.rows[${index}]`;
      const row = object(item, path);
      const userId = maybe(row.userId, `${path}.userId`, text);
      const wallet = maybe(row.wallet, `${path}.wallet`, text);
      if (!userId && !wallet) throw new UsageReportShapeError(path);
      return {
        userId,
        wallet,
        chatRuns: count(row.chatRuns, `${path}.chatRuns`),
        lastRunAt: text(row.lastRunAt, `${path}.lastRunAt`),
        ...totals(row, path),
      };
    }),
    page: count(report.page, "$.page"),
    hasNext: report.hasNext === true,
    note: text(report.note, "$.note"),
  };
}

/** A run's spend: unknown shows as a dash, and a few cents never shows as $0.00. */
export function formatCost(value: number | null) {
  if (value === null) return missingValue;
  if (value > 0 && value < 0.01) return "< $0.01";
  return formatUsd(value);
}

/** The account's user id, or its wallet when it chatted without signing in. */
export function accountLabel(row: Pick<UsageAccountRow, "userId" | "wallet">) {
  return row.userId ?? `Wallet ${shortId(row.wallet)}`;
}

/** Splits `cencori/gpt-5.5` into where the tokens went and the model. */
export function modelParts(model: string) {
  const slash = model.indexOf("/");
  return slash < 0
    ? { gateway: null, name: model }
    : { gateway: model.slice(0, slash), name: model.slice(slash + 1) };
}

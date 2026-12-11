import type { MessageKey, Translate } from "@/i18n/i18n";

/**
 * Strategy templates and paper runs. Mirrors `api/types/strategies.ts` and the
 * routes in `api/src/strategies/strategies.controller.ts`.
 */

/** The pull request whose preview shows strategies before the flag is on. */
export const STRATEGIES_PR = "236";

/** Shown in that preview, or wherever the flag turns them on. */
export function strategiesEnabled() {
  return (
    process.env.NEXT_PUBLIC_STRATEGIES_ENABLED === "true" ||
    (process.env.NEXT_PUBLIC_DEPLOYMENT_ENV === "preview" &&
      process.env.NEXT_PUBLIC_PREVIEW_PR_NUMBER === STRATEGIES_PR)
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
  testPeriods: TestPeriods | null;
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
  /** From the version's gate report; null before it was gated. */
  history: VersionHistory | null;
}

export interface RunSummary {
  id: string;
  versionId: string;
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
  | "created" | "params" | "limits" | "hold" | "release" | "decision" | "order" | "fill" | "skip" | "summary" | "watch" | "ended";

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
  watch: "strategies.event.watch",
  ended: "strategies.event.ended",
};

/** Two-week tests on paper money. Mirrors the test types in `api/types/strategies.ts`. */
export type StrategyTestStatus = "running" | "done" | "failed";

export interface TestAssetSource {
  asset: string;
  source: "coingecko" | "tokens";
  coingeckoId: string | null;
  mint: string | null;
  sessionsBefore: number;
}

export type TestPlayKind = "buy" | "sell" | "skip" | "hold" | "error";

export interface TestPlay {
  kind: TestPlayKind;
  asset: string | null;
  usd: number | null;
  shares: number | null;
  price: number | null;
  costUsd: number | null;
  reason: string | null;
  explanation: string;
}

export interface TestDay {
  session: string;
  at: string;
  closes: Record<string, number>;
  targets: Record<string, number>;
  checks: Check[];
  plays: TestPlay[];
  equityUsd: number;
  cashUsd: number;
  buyAndHoldUsd: number;
}

export interface StrategyTestResult {
  window: { from: string; to: string; sessions: number };
  startingUsd: number;
  assets: string[];
  params: Record<string, ParamValue>;
  limits: RunLimits;
  roundTripBps: Record<string, number>;
  feeUsd: number;
  sources: TestAssetSource[];
  indexSource: TestAssetSource;
  days: TestDay[];
  endUsd: number;
  buyAndHoldEndUsd: number;
  costUsd: number;
  fills: number;
  skips: number;
  /** Set when a loss limit stopped the test; tests from before this field have none. */
  stop?: { session: string; cause: string } | null;
  endWeights?: Record<string, number>;
  warnings: string[];
}

export interface StrategyTestView {
  id: string;
  versionId: string;
  status: StrategyTestStatus;
  assets: string[];
  params: Record<string, ParamValue>;
  startingUsd: number;
  windowStart: string | null;
  windowEnd: string | null;
  sources: TestAssetSource[];
  result: StrategyTestResult | null;
  endUsd: number | null;
  buyAndHoldEndUsd: number | null;
  summary: string | null;
  summaryModel: string | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

/** Paper money a test may start with, in USD. */
export const TEST_FUNDS = { min: 100, max: 100_000, default: 10_000 } as const;

/** A preset test window, as the API serves it with the strategies. */
export interface TestPeriodOption {
  id: string;
  unit: "week" | "month" | "year";
  count: number;
  sessions: number;
}
export interface TestPeriods {
  periods: TestPeriodOption[];
  defaultPeriod: string;
  customSessions: { min: number; max: number };
}
/** The picker's own choice for custom dates; never sent as a period. */
export const CUSTOM_PERIOD = "custom";
export interface TestWindow {
  period: string;
  from: string;
  to: string;
}

const UNITS = ["week", "month", "year"] as const;
const isUnit = (v: unknown): v is TestPeriodOption["unit"] => typeof v === "string" && (UNITS as readonly string[]).includes(v);

/**
 * The test periods from `GET /strategies`; the API is their only definition.
 * Null when it sends none (an older API), and the page then tests the
 * server's default window.
 */
export function parseTestPeriods(raw: unknown): TestPeriods | null {
  const r = isRecord(raw) ? raw : {};
  const periods = (Array.isArray(r.periods) ? r.periods : []).flatMap((p: unknown): TestPeriodOption[] =>
    isRecord(p) && typeof p.id === "string" && p.id !== CUSTOM_PERIOD && isUnit(p.unit) && typeof p.count === "number" && typeof p.sessions === "number"
      ? [{ id: p.id, unit: p.unit, count: p.count, sessions: p.sessions }]
      : [],
  );
  const custom = isRecord(r.customSessions) ? r.customSessions : {};
  if (!periods.length || typeof custom.min !== "number" || typeof custom.max !== "number") return null;
  const defaultPeriod = typeof r.defaultPeriod === "string" && periods.some((p) => p.id === r.defaultPeriod) ? r.defaultPeriod : periods[0].id;
  return { periods, defaultPeriod, customSessions: { min: custom.min, max: custom.max } };
}

/**
 * The request fields for a window; custom dates are checked here and again
 * by the server. No period means the server's default.
 */
export function testWindowBody(w: TestWindow): { period?: string } | { from: string; to: string } | null {
  if (!w.period) return {};
  if (w.period !== CUSTOM_PERIOD) return { period: w.period };
  const date = /^\d{4}-\d{2}-\d{2}$/;
  return date.test(w.from) && date.test(w.to) && w.from <= w.to ? { from: w.from, to: w.to } : null;
}

const TEST_STATUSES: readonly StrategyTestStatus[] = ["running", "done", "failed"];
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Checks a test from the API before the pages read it: the fields they
 * branch on and the arrays they map over. Throws on anything else.
 */
export function parseStrategyTest(raw: unknown): StrategyTestView {
  const fail = (why: string): never => {
    throw new Error(`Unexpected strategy test: ${why}`);
  };
  if (!isRecord(raw)) return fail("not an object");
  if (typeof raw.id !== "string" || typeof raw.versionId !== "string") fail("missing ids");
  if (!TEST_STATUSES.includes(raw.status as StrategyTestStatus)) fail("unknown status");
  if (!Array.isArray(raw.assets) || !raw.assets.every((a) => typeof a === "string")) fail("assets");
  if (typeof raw.startingUsd !== "number") fail("startingUsd");
  if (!Array.isArray(raw.sources)) fail("sources");
  const result = raw.result;
  if (result !== null) {
    if (!isRecord(result) || !Array.isArray(result.days) || !Array.isArray(result.warnings)) fail("result");
    const r = result as Record<string, unknown>;
    for (const day of r.days as unknown[])
      if (!isRecord(day) || typeof day.session !== "string" || typeof day.equityUsd !== "number" || typeof day.buyAndHoldUsd !== "number" || !Array.isArray(day.plays)) fail("day");
  }
  // Every field the pages read was checked above; the rest are display strings and numbers.
  return raw as unknown as StrategyTestView;
}

export const TEST_STATUS_LABEL: Record<StrategyTestStatus, MessageKey> = {
  running: "strategies.test.status.running",
  done: "strategies.test.status.done",
  failed: "strategies.test.status.failed",
};

export const VERSION_STATUS_LABEL: Record<VersionStatus, MessageKey> = {
  draft: "strategies.versionStatus.draft",
  gated: "strategies.versionStatus.gated",
  paper: "strategies.versionStatus.paper",
  approved: "strategies.versionStatus.approved",
  live: "strategies.versionStatus.live",
  retired: "strategies.versionStatus.retired",
};

export const PLAY_LABEL: Record<TestPlayKind, MessageKey> = {
  buy: "strategies.test.play.buy",
  sell: "strategies.test.play.sell",
  skip: "strategies.test.play.skip",
  hold: "strategies.test.play.hold",
  error: "strategies.test.play.error",
};

/** Params carried from a test to the run-start page, as a query value. */
export function encodeTestParams(params: Record<string, ParamValue>) {
  return JSON.stringify(params);
}

/** Params from the query, kept only when every value is a number or string. */
export function decodeTestParams(value: string | undefined): Record<string, ParamValue> | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!isRecord(parsed)) return null;
    const entries = Object.entries(parsed);
    if (entries.length > 12 || !entries.every(([, v]) => typeof v === "number" || typeof v === "string")) return null;
    return Object.fromEntries(entries) as Record<string, ParamValue>;
  } catch {
    return null;
  }
}

export interface PeriodStats {
  cagrPct: number;
  maxDrawdownPct: number;
}

export interface HistoryPeriod {
  label: string;
  from: string;
  to: string;
  strategy: PeriodStats | null;
  buyAndHold: PeriodStats | null;
}

/** What a version's checks found on history: each period next to holding, and its latest targets. */
export interface VersionHistory {
  periods: HistoryPeriod[];
  latest: { at: string; targets: Record<string, number> } | null;
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function periodStats(v: unknown): PeriodStats | null {
  return isRecord(v) && isNum(v.cagrPct) && isNum(v.maxDrawdownPct) ? { cagrPct: v.cagrPct, maxDrawdownPct: v.maxDrawdownPct } : null;
}

/** The parts of a gate report the strategy page shows, skipping anything malformed. */
export function parseVersionHistory(report: unknown): VersionHistory | null {
  if (!isRecord(report)) return null;
  const periods = (Array.isArray(report.periods) ? report.periods : []).flatMap((p): HistoryPeriod[] =>
    isRecord(p) && typeof p.label === "string" && typeof p.from === "string" && typeof p.to === "string"
      ? [{ label: p.label, from: p.from, to: p.to, strategy: periodStats(p.strategy), buyAndHold: periodStats(p.buyAndHold) }]
      : [],
  );
  const raw = isRecord(report.latest) ? report.latest : null;
  const targets = raw && isRecord(raw.targets)
    ? Object.fromEntries(Object.entries(raw.targets).filter((e): e is [string, number] => isNum(e[1]) && e[1] > 0))
    : null;
  const latest = raw && typeof raw.at === "string" && targets ? { at: raw.at, targets } : null;
  return { periods, latest };
}

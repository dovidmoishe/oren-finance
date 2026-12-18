import type {
  Check,
  ParamSchema,
  Params,
  RunEventType,
  RunLimitsDoc,
  RunStatus,
  StrategyAuthorKind,
  StrategyDraftProgress,
  StrategyTestResult,
  StrategyTestStatus,
  TestPlayKind,
  VersionStatus,
} from '@/types/strategies'

/** Display copy for strategies, worded as on the web (`apps/web/i18n/messages/en.json`, `strategies.*`). */
export const RUN_STATUS_LABEL: Record<RunStatus, string> = { running: 'Running', held: 'Stopped', ended: 'Ended' }

export const AUTHOR_LABEL: Record<StrategyAuthorKind, string> = {
  oren: 'Built by Oren',
  agent: 'Written by Oren',
  user: 'Yours',
}

export const VERSION_STATUS_LABEL: Record<VersionStatus, string> = {
  draft: 'Draft',
  gated: 'Checked',
  paper: 'On paper',
  approved: 'Approved',
  live: 'Live',
  retired: 'Retired',
}

export const EVENT_LABEL: Record<RunEventType, string> = {
  created: 'Started',
  params: 'Settings',
  limits: 'Limits',
  hold: 'Stopped',
  release: 'Resumed',
  decision: 'Decision',
  order: 'Order',
  fill: 'Trade',
  skip: 'Skipped',
  summary: 'Day',
  watch: 'Finding',
  ended: 'Ended',
}

export const TEST_STATUS_LABEL: Record<StrategyTestStatus, string> = {
  running: 'Running',
  done: 'Done',
  failed: 'Did not finish',
}

export const PLAY_LABEL: Record<TestPlayKind, string> = {
  buy: 'Bought',
  sell: 'Sold',
  skip: 'Skipped',
  hold: 'Held',
  error: 'Error',
}

/** Paper money a test may start with. */
export const TEST_FUNDS = { min: 100, max: 100_000, default: 10_000 } as const

/** Change from `from` to `value` in percent, or null when either is unknown. */
export function changePct(value: number | null | undefined, from: number | null | undefined) {
  if (value == null || !from) return null
  return (100 * (value - from)) / from
}

/** A check's reading, "12.4 vs 10", or null when it has no value yet. */
export function checkReading(check: Check) {
  const n = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 2 })
  if (check.value === null) return null
  return check.threshold === null ? n(check.value) : `${n(check.value)} vs ${n(check.threshold)}`
}

/**
 * A run's limits without `maxCostPctPerYear`, the retired trading-cost budget that runs saved
 * before its removal still carry, so saving the limits never sends it back.
 */
export function currentLimits(limits: RunLimitsDoc & { maxCostPctPerYear?: unknown }): RunLimitsDoc {
  const { maxCostPctPerYear, ...rest } = limits
  return rest
}

/**
 * Micro-USDC as a string (the book's cash) to dollars, for display only. The split keeps the
 * whole dollars exact however large the amount is.
 */
export function microUsd(raw: string) {
  if (!/^-?\d+$/.test(raw)) return undefined
  const value = BigInt(raw)
  const sign = value < 0n ? -1 : 1
  const abs = value < 0n ? -value : value
  return sign * (Number(abs / 1_000_000n) + Number(abs % 1_000_000n) / 1e6)
}

/** Settings outside the version's ranges, as sentences; the server checks them again. */
export function paramErrors(schema: ParamSchema, params: Params) {
  const out: string[] = []
  for (const [name, spec] of Object.entries(schema)) {
    if (spec.type !== 'integer' && spec.type !== 'number') continue
    const value = Number(params[name] ?? spec.default)
    if (!Number.isFinite(value) || value < spec.min || value > spec.max)
      out.push(`${spec.label} must be between ${spec.min} and ${spec.max}`)
    else if (spec.type === 'integer' && !Number.isInteger(value)) out.push(`${spec.label} must be a whole number`)
  }
  return out
}

/** The bounds `apps/api/src/strategies/limits.ts` enforces, so a bad value is caught before sending. */
export const LIMIT_BOUNDS = {
  maxDrawdownPct: { min: 2, max: 90 },
  maxDailyLossPct: { min: 1, max: 50 },
  maxPositionPct: { min: 1, max: 100 },
  maxOrderUsd: { min: 1, max: 1_000_000 },
  maxRoundTripBps: { min: 10, max: 500 },
} as const

export function limitErrors(limits: RunLimitsDoc) {
  const out: string[] = []
  const range = (value: number, min: number, max: number, label: string) => {
    if (!Number.isFinite(value) || value < min || value > max) out.push(`${label} must be between ${min} and ${max}`)
  }
  range(
    limits.maxDrawdownPct,
    LIMIT_BOUNDS.maxDrawdownPct.min,
    LIMIT_BOUNDS.maxDrawdownPct.max,
    'The fall from the peak',
  )
  if (limits.maxDailyLossPct !== null)
    range(
      limits.maxDailyLossPct,
      LIMIT_BOUNDS.maxDailyLossPct.min,
      LIMIT_BOUNDS.maxDailyLossPct.max,
      'The one-day fall',
    )
  range(
    limits.maxPositionPct,
    LIMIT_BOUNDS.maxPositionPct.min,
    LIMIT_BOUNDS.maxPositionPct.max,
    'The share in one asset',
  )
  range(limits.maxOrderUsd, LIMIT_BOUNDS.maxOrderUsd.min, LIMIT_BOUNDS.maxOrderUsd.max, 'The largest buy')
  // The editor displays percent, while the API accepts only whole basis points.
  const spread = LIMIT_BOUNDS.maxRoundTripBps
  const bps = limits.maxRoundTripBps
  if (!Number.isInteger(bps) || bps < spread.min || bps > spread.max)
    out.push(`The widest spread must be between ${spread.min / 100}% and ${spread.max / 100}% in steps of 0.01%`)
  return out
}

/** Each param's starting value: what the run or test already has, else the schema default. */
export function initialParams(schema: ParamSchema, given?: Params | null): Params {
  const out: Params = {}
  for (const [name, spec] of Object.entries(schema)) out[name] = given?.[name] ?? spec.default
  return out
}

/** Moves a number setting by one step within its range, keeping decimals tidy. */
export function stepParam(spec: { min: number; max: number; step?: number; type: string }, value: number, dir: 1 | -1) {
  const step = spec.step ?? (spec.type === 'integer' ? 1 : Math.max((spec.max - spec.min) / 20, 0.01))
  const next = Math.min(spec.max, Math.max(spec.min, value + dir * step))
  return Number(next.toFixed(6))
}

/** The test's two lines for its chart: the rules' value and buying and holding, day by day. */
export function testSeries(result: StrategyTestResult) {
  const start = result.startingUsd
  return {
    rules: [start, ...result.days.map((d) => d.equityUsd)],
    hold: [start, ...result.days.map((d) => d.buyAndHoldUsd)],
  }
}

/** Target weights as "QQQ 60% · cash 40%", or null for all cash. */
export function describeTargets(targets: Record<string, number>) {
  const parts = Object.entries(targets)
    .filter(([, weight]) => weight > 0.0005)
    .sort(([, a], [, b]) => b - a)
    .map(([asset, weight]) => `${asset} ${Math.round(weight * 100)}%`)
  return parts.length ? parts.join(' · ') : null
}

/** SVG paths for several series on one shared scale, with a little room above and below. */
export function seriesPaths(series: number[][], width: number, height: number, pad = 6) {
  const all = series.flat().filter(Number.isFinite)
  if (!all.length || width <= 0) return series.map(() => '')
  const min = Math.min(...all)
  const max = Math.max(...all)
  const span = max - min || 1
  const y = (v: number) => pad + (1 - (v - min) / span) * (height - pad * 2)
  return series.map((points) => {
    const dx = points.length > 1 ? width / (points.length - 1) : 0
    return points.map((v, i) => `${i ? 'L' : 'M'}${(i * dx).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  })
}

export type DraftStage = { label: string; state: 'done' | 'active' | 'waiting' }

const DRAFT_STAGES = ['Write the rules as code', 'Test them on prices since 2000', 'Save it for your review']

/** Which stage the author is on; fixing a failed draft happens inside the test stage. */
const STAGE_AT: Record<StrategyDraftProgress['step'], number> = {
  queued: -1,
  writing: 0,
  testing: 1,
  fixing: 1,
  saving: 2,
  done: 3,
}

export function draftStages(step: StrategyDraftProgress['step'] | undefined): DraftStage[] {
  const at = STAGE_AT[step ?? 'queued']
  return DRAFT_STAGES.map((label, i) => ({ label, state: i < at ? 'done' : i === at ? 'active' : 'waiting' }))
}

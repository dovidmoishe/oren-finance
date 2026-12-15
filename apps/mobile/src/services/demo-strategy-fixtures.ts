/**
 * Demo data for the agents and playbook screens, served only in demo mode (`DEMO_MODE`, no API).
 * Every name, value and event here is illustrative sample data for UI work, never real prices or
 * results, and the app labels demo mode wherever it runs.
 */
import type { RunFinding } from '@/lib/agents'
import type {
  Params,
  RulesCard,
  RunLimitsDoc,
  StrategiesResponse,
  StrategyRunSummary,
  StrategyRunView,
  StrategyTestResult,
  StrategyTestView,
  StrategyVersionView,
  TestDay,
} from '@/types/strategies'

const HOUR = 3_600_000
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString()
const ahead = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString()

/** How long a demo try stays "running", so the loading screen can be seen. */
const DEMO_TEST_MS = 7_000

const limits: RunLimitsDoc = {
  version: 1,
  allowedAssets: ['QQQ'],
  maxPositionPct: 100,
  maxOrderUsd: 10_000,
  maxDrawdownPct: 20,
  maxDailyLossPct: 5,
  maxCostPctPerYear: 1,
  maxRoundTripBps: 60,
}

const trendCard: RulesCard = {
  name: 'Trend switch',
  summary:
    'Holds QQQ while it closes above its 200-day average and moves to cash after a close below it. It checks once a day after the close, so it lags in sharp turns.',
  changesFromThesis: [],
  assets: ['QQQ'],
  params: [{ name: 'average_days', label: 'Average length', value: 200, allowed: '50 to 250 days' }],
  checks: ['QQQ closed above its 200-day average', 'Spread under the cap'],
  behaviour: {
    worstDropPct: -23,
    buyAndHoldWorstDropPct: -83,
    investedPct: 71,
    changesPerYear: 4,
    costPctPerYear: 0.12,
  },
  warnings: [],
  gatesPassed: true,
}

const SOURCE = `export const params = {
  average_days: { type: 'integer', label: 'Average length', min: 50, max: 250, default: 200 },
}

export function decide(ctx, p) {
  const closes = ctx.closes.QQQ
  const avg = mean(closes.slice(-p.average_days))
  const above = closes.at(-1) > avg
  return {
    targets: above ? { QQQ: 1 } : {},
    checks: [{ id: 'above', label: 'QQQ closed above its average', value: closes.at(-1), threshold: avg, pass: above }],
  }
}`

const versions: Record<string, StrategyVersionView> = {
  'demo-v-trend': {
    id: 'demo-v-trend',
    version: 3,
    status: 'paper',
    source: SOURCE,
    paramsSchema: {
      average_days: { type: 'integer', label: 'Average length', min: 50, max: 250, default: 200, step: 10 },
    },
    card: trendCard,
    defaultAssets: ['QQQ'],
    defaultLimits: limits,
  },
  'demo-v-calm': {
    id: 'demo-v-calm',
    version: 1,
    status: 'paper',
    source: SOURCE,
    paramsSchema: {},
    card: {
      ...trendCard,
      name: 'Calm split',
      summary: 'Keeps 60% in SPY and 40% in cash, and rebalances once a month.',
      assets: ['SPY'],
      params: [],
      checks: ['First market day of the month'],
    },
    defaultAssets: ['SPY'],
    defaultLimits: { ...limits, allowedAssets: ['SPY'] },
  },
}

export const demoStrategies: StrategiesResponse = {
  strategies: [
    {
      id: 'demo-s-trend',
      slug: 'trend-switch',
      name: 'Trend switch',
      summary: 'QQQ above its 200-day average, cash below',
      authorKind: 'oren',
      thesis: null,
      versionId: 'demo-v-trend',
      version: 3,
      status: 'paper',
      model: null,
      changes: [],
      costPctPerYear: 0.12,
      defaultAssets: ['QQQ'],
      createdAt: ago(900),
    },
    {
      id: 'demo-s-calm',
      slug: 'calm-split',
      name: 'Calm split',
      summary: '60% SPY, 40% cash, rebalanced monthly',
      authorKind: 'oren',
      thesis: null,
      versionId: 'demo-v-calm',
      version: 1,
      status: 'paper',
      model: null,
      changes: [],
      costPctPerYear: 0.04,
      defaultAssets: ['SPY'],
      createdAt: ago(800),
    },
    {
      id: 'demo-s-mine',
      slug: null,
      name: 'Chip leaders',
      summary: 'NVDA and AAPL while both trend up',
      authorKind: 'agent',
      thesis: 'Own the chip leaders only while they trend',
      versionId: 'demo-v-trend',
      version: 1,
      status: 'paper',
      model: 'demo',
      changes: [],
      costPctPerYear: 0.3,
      defaultAssets: ['NVDA', 'AAPL'],
      createdAt: ago(100),
    },
  ],
  limitLabels: {
    allowedAssets: 'Assets',
    maxPositionPct: 'Largest position',
    maxOrderUsd: 'Largest order',
    maxDrawdownPct: 'Stop after a drop of',
    maxDailyLossPct: 'Pause after a day down',
    maxCostPctPerYear: 'Trading costs a year',
    maxRoundTripBps: 'Widest spread',
  },
  maxCostBudgetPct: 2,
  testPeriods: {
    periods: [
      { id: '2w', unit: 'week', count: 2, sessions: 10 },
      { id: '3m', unit: 'month', count: 3, sessions: 63 },
      { id: '1y', unit: 'year', count: 1, sessions: 252 },
    ],
    defaultPeriod: '3m',
    customSessions: { min: 5, max: 1_260 },
  },
}

export const demoVersion = (id: string) => versions[id] ?? versions['demo-v-trend']

const runs: StrategyRunSummary[] = [
  {
    id: 'demo-run-pine',
    versionId: 'demo-v-trend',
    name: 'Pine',
    strategyName: 'Trend switch',
    openFindings: 1,
    latest: {
      type: 'fill',
      explanation: 'Bought QQQ: it closed above its 200-day average. It sells after a close below it.',
      at: ago(20),
    },
    version: 3,
    mode: 'paper',
    assets: ['QQQ'],
    status: 'running',
    holdReasons: [],
    valueUsd: 10_412.37,
    startingUsd: 10_000,
    lastDecisionAt: ago(20),
    createdAt: ago(200),
  },
  {
    id: 'demo-run-meadow',
    versionId: 'demo-v-calm',
    name: 'Meadow',
    strategyName: 'Calm split',
    openFindings: 0,
    latest: null,
    version: 1,
    mode: 'paper',
    assets: ['SPY'],
    status: 'held',
    holdReasons: ['You paused it on Dec 9.'],
    valueUsd: 9_871.04,
    startingUsd: 10_000,
    lastDecisionAt: ago(60),
    createdAt: ago(400),
  },
  {
    id: 'demo-run-old',
    versionId: 'demo-v-trend',
    name: 'First try',
    strategyName: 'Trend switch',
    openFindings: 0,
    latest: { type: 'ended', explanation: 'You ended it.', at: ago(700) },
    version: 2,
    mode: 'paper',
    assets: ['QQQ'],
    status: 'ended',
    holdReasons: [],
    valueUsd: 10_096.5,
    startingUsd: 10_000,
    lastDecisionAt: ago(700),
    createdAt: ago(1_200),
  },
]

export const demoRuns = () => runs

export function demoRun(id: string): StrategyRunView {
  const summary = runs.find((r) => r.id === id) ?? runs[0]
  const version = demoVersion(summary.versionId)
  const running = summary.status === 'running'
  return {
    id: summary.id,
    name: summary.name,
    strategyName: summary.strategyName,
    versionId: summary.versionId,
    status: summary.status,
    holdReasons: summary.holdReasons,
    assets: summary.assets,
    params: { average_days: 200 },
    paramsSchema: version.paramsSchema,
    limits: version.defaultLimits,
    limitLines: ['Stop after a 20% drop', 'Pause after a 5% day down', 'Trading costs up to 1% a year'],
    book: {
      cashUsdcRaw: '412370000',
      positions: {},
      peakUsd: 10_530,
      previousCloseUsd: 10_380,
      markDay: '2026-12-10',
      lastMarkUsd: summary.valueUsd,
      lastMarkAt: ago(20),
      costs: [{ at: ago(20), usd: 2.41 }],
      startingUsd: summary.startingUsd ?? 10_000,
    },
    nextAt: running ? ahead(4) : null,
    lastDecisionAt: summary.lastDecisionAt,
    endedAt: summary.status === 'ended' ? ago(700) : null,
    createdAt: summary.createdAt,
    card: version.card,
    decision: {
      at: ago(20),
      targets: running ? { QQQ: 0.96 } : { SPY: 0.6 },
      checks: [
        {
          id: 'above',
          label: 'QQQ closed above its 200-day average',
          value: 522.8,
          threshold: 498.1,
          pass: true,
        },
        { id: 'spread', label: 'Spread under the cap', value: 18, threshold: 60, pass: true },
        { id: 'costs', label: 'Costs under the yearly budget', value: 0.4, threshold: 1, pass: true },
      ],
    },
    events: [
      {
        id: 5,
        at: ago(20),
        type: 'fill',
        explanation: 'Bought QQQ: it closed above its 200-day average. It sells after a close below it.',
      },
      {
        id: 4,
        at: ago(44),
        type: 'skip',
        explanation:
          'Skipped a buy of QQQ: the spread was 72 bps, over the 60 bps cap. It tries again at the next check.',
      },
      {
        id: 3,
        at: ago(68),
        type: 'decision',
        explanation: 'Stayed in cash: QQQ closed below its 200-day average.',
      },
      { id: 2, at: ago(150), type: 'limits', explanation: 'You approved new limits: stop after a 20% drop.' },
      { id: 1, at: ago(200), type: 'created', explanation: 'Started with $10,000 of paper money.' },
    ],
  }
}

const findings: Record<string, RunFinding[]> = {
  'demo-run-pine': [
    {
      id: 'demo-finding-1',
      kind: 'skips_repeat',
      status: 'open',
      facts: { skips: 3 },
      note: 'Pine skipped 3 buys this week because the QQQ spread was over its 60 bps cap.',
      noteModel: 'template',
      proposal: {
        params: [],
        limits: { from: ['Widest spread: 60 bps'], to: ['Widest spread: 80 bps'] },
        reason: 'A wider cap lets it buy on thin afternoons; each fill may cost a little more.',
      },
      openedAt: ago(10),
    },
  ],
}

export const demoFindings = (runId: string) => findings[runId] ?? []

// ---------------------------------------------------------------------------------------------
// Tries on history

/** Weekdays from `from` to `to`, as YYYY-MM-DD (demo stand-in for NYSE sessions). */
function weekdays(from: string, to: string) {
  const out: string[] = []
  for (let t = Date.parse(`${from}T12:00:00Z`); t <= Date.parse(`${to}T12:00:00Z`); t += 24 * HOUR) {
    const day = new Date(t).getUTCDay()
    if (day !== 0 && day !== 6) out.push(new Date(t).toISOString().slice(0, 10))
  }
  return out
}

function demoResult(params: Params): StrategyTestResult {
  const sessions = weekdays('2026-09-14', '2026-12-10')
  let equity = 10_000
  let hold = 10_000
  const days = sessions.map((session, i): TestDay => {
    // A smooth made-up wiggle, not market data.
    hold *= 1 + 0.004 * Math.sin(i / 3.1) + 0.0012
    const invested = i < 18 || i > 34
    equity *= invested ? 1 + 0.004 * Math.sin(i / 3.1) + 0.0011 : 1
    const plays =
      i === 18
        ? [play('sell', 'Sold QQQ: it closed below its 200-day average. It buys back after a close above it.')]
        : i === 35
          ? [play('buy', 'Bought QQQ: it closed above its 200-day average. It sells after a close below it.')]
          : i === 26
            ? [play('skip', 'Skipped a buy of QQQ: the spread was over the 60 bps cap.')]
            : []
    return {
      session,
      at: `${session}T21:00:00Z`,
      closes: { QQQ: 500 },
      targets: invested ? { QQQ: 1 } : {},
      checks: [],
      plays,
      equityUsd: equity,
      cashUsd: invested ? 0 : equity,
      buyAndHoldUsd: hold,
    }
  })
  return {
    window: { from: sessions[0], to: sessions[sessions.length - 1], sessions: sessions.length },
    startingUsd: 10_000,
    assets: ['QQQ'],
    params,
    limits,
    roundTripBps: { QQQ: 20 },
    feeUsd: 0.05,
    sources: [],
    indexSource: { asset: 'QQQ', source: 'coingecko', coingeckoId: null, mint: null, sessionsBefore: 300 },
    days,
    endUsd: equity,
    buyAndHoldEndUsd: hold,
    costUsd: 4.12,
    fills: 2,
    skips: 1,
    stop: null,
    endWeights: { QQQ: 1 },
    warnings: ['Demo data: these numbers are made up for the demo.'],
  }
}

function play(kind: 'buy' | 'sell' | 'skip', explanation: string) {
  return { kind, asset: 'QQQ', usd: null, shares: null, price: null, costUsd: null, reason: null, explanation }
}

type DemoTest = Omit<StrategyTestView, 'status' | 'result'> & { startedAt: number }

const tests = new Map<string, DemoTest>()
let nextTest = 1

function newTest(id: string, versionId: string, params: Params, assets?: string[]): DemoTest {
  const test: DemoTest = {
    id,
    versionId,
    assets: assets ?? ['QQQ'],
    params,
    startingUsd: 10_000,
    windowStart: '2026-09-14',
    windowEnd: '2026-12-10',
    sources: [],
    endUsd: null,
    buyAndHoldEndUsd: null,
    summary: null,
    summaryModel: null,
    error: null,
    createdAt: new Date().toISOString(),
    finishedAt: null,
    startedAt: Date.now(),
  }
  tests.set(id, test)
  return test
}

/** Starts a demo try that reads as running for a few seconds, then finishes. */
export function demoStartTest(versionId: string, request: { params: Params; assets?: string[] }) {
  return demoTest(newTest(`demo-test-${nextTest++}`, versionId, request.params, request.assets).id)
}

export function demoTest(id: string): StrategyTestView {
  const { startedAt, ...test } = tests.get(id) ?? newTest(id, 'demo-v-trend', { average_days: 200 })
  if (Date.now() - startedAt < DEMO_TEST_MS) return { ...test, status: 'running', result: null }
  const result = demoResult(test.params)
  return {
    ...test,
    status: 'done',
    result,
    endUsd: result.endUsd,
    buyAndHoldEndUsd: result.buyAndHoldEndUsd,
    summary:
      'The rules sold QQQ in early October after a close below the 200-day average and bought back in early November. Out of the market for those weeks, they missed part of the dip and part of the rebound. One buy was skipped for a wide spread.',
    summaryModel: 'template',
    finishedAt: new Date(startedAt + DEMO_TEST_MS).toISOString(),
  }
}

export const demoTests = (): StrategyTestView[] => [...tests.keys()].map(demoTest).reverse()

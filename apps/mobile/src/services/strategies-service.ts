import { apiRequest } from './api-client'
import { DEMO_MODE } from './config'
import {
  demoFindings,
  demoRun,
  demoRuns,
  demoStartTest,
  demoStrategies,
  demoTest,
  demoTests,
  demoVersion,
} from './demo-strategy-fixtures'
import { normalizeRunSummary, parseFinding, parseFindings } from '@/lib/agents'
import { currentLimits } from '@/lib/strategies'
import type {
  Params,
  RunLimitsDoc,
  StrategiesResponse,
  StrategyDraftView,
  StrategyRunSummary,
  StrategyRunView,
  StrategyTestView,
  StrategyVersionView,
} from '@/types/strategies'

/**
 * Strategies on paper money (`/me/strateg…`). Nothing here signs or moves funds: starting,
 * pausing or changing a run are plain authenticated calls, and the server enforces limits.
 */
const me = { authenticated: true } as const

export async function strategyAccess(signal?: AbortSignal) {
  if (DEMO_MODE) return true
  const { enabled } = await apiRequest<{ enabled: boolean }>('/me/strategy-access', { ...me, signal })
  return enabled
}

export const listStrategies = (signal?: AbortSignal) =>
  DEMO_MODE ? Promise.resolve(demoStrategies) : apiRequest<StrategiesResponse>('/me/strategies', { ...me, signal })

export const getVersion = (id: string, signal?: AbortSignal) =>
  DEMO_MODE
    ? Promise.resolve(demoVersion(id))
    : apiRequest<StrategyVersionView>(`/me/strategies/versions/${encodeURIComponent(id)}`, { ...me, signal })

export async function listRuns(signal?: AbortSignal) {
  if (DEMO_MODE) return demoRuns()
  const { runs } = await apiRequest<{ runs: StrategyRunSummary[] }>('/me/strategy-runs', { ...me, signal })
  return runs.map(normalizeRunSummary)
}

export async function getRun(id: string, signal?: AbortSignal) {
  if (DEMO_MODE) return demoRun(id)
  const run = await apiRequest<StrategyRunView>(`/me/strategy-runs/${encodeURIComponent(id)}`, { ...me, signal })
  // An older API sends no names; the agent then goes by its playbook's.
  const strategyName = typeof run.strategyName === 'string' ? run.strategyName : run.card.name
  return {
    ...run,
    strategyName,
    name: typeof run.name === 'string' && run.name ? run.name : strategyName,
    limits: currentLimits(run.limits),
  }
}

export async function startRun(request: {
  versionId: string
  assets: string[]
  params?: Params
  limits?: RunLimitsDoc
  /** The agent's name; blank or absent uses the playbook's. */
  name?: string
}) {
  if (DEMO_MODE) return 'demo-run-pine'
  const { id } = await apiRequest<{ id: string }>('/me/strategy-runs', { ...me, method: 'POST', body: request })
  return id
}

export type RunAction = 'pause' | 'resume' | 'end'

export async function runAction(id: string, action: RunAction) {
  if (DEMO_MODE) return
  await apiRequest(`/me/strategy-runs/${encodeURIComponent(id)}/${action}`, { ...me, method: 'POST' })
}

/** Names an agent; a blank name goes back to its playbook's. Returns the name the API kept. */
export async function renameRun(id: string, name: string) {
  if (DEMO_MODE) return name
  const body = await apiRequest<unknown>(`/me/strategy-runs/${encodeURIComponent(id)}/name`, {
    ...me,
    method: 'PUT',
    body: { name },
  })
  const kept = typeof body === 'object' && body !== null && 'name' in body ? body.name : null
  return typeof kept === 'string' ? kept : null
}

/** What needs the user on an agent: the Watcher's and Re-tester's open findings. */
export async function listFindings(runId: string, signal?: AbortSignal) {
  if (DEMO_MODE) return demoFindings(runId)
  const body = await apiRequest<unknown>(`/me/strategy-runs/${encodeURIComponent(runId)}/findings`, { ...me, signal })
  return parseFindings(body)
}

export type FindingAction = 'apply' | 'dismiss'

/** Apply a finding's proposed change or dismiss it; the server checks the change again. */
export async function actOnFinding(runId: string, findingId: string, action: FindingAction) {
  if (DEMO_MODE) throw new Error('Demo mode does not change findings.')
  const body = await apiRequest<unknown>(
    `/me/strategy-runs/${encodeURIComponent(runId)}/findings/${encodeURIComponent(findingId)}/${action}`,
    { ...me, method: 'POST' },
  )
  return parseFinding(body)
}

export async function setRunParams(id: string, params: Params) {
  if (DEMO_MODE) return
  await apiRequest(`/me/strategy-runs/${encodeURIComponent(id)}/params`, { ...me, method: 'PUT', body: { params } })
}

export async function setRunLimits(id: string, limits: RunLimitsDoc) {
  if (DEMO_MODE) return
  await apiRequest(`/me/strategy-runs/${encodeURIComponent(id)}/limits`, { ...me, method: 'PUT', body: { limits } })
}

/** A test window: a preset id from the served periods, or custom dates; empty for the server's default. */
export type TestWindowRequest = { period?: string } | { from: string; to: string }

export const startTest = (
  versionId: string,
  request: { startingUsd: number; params: Params; assets?: string[] } & TestWindowRequest,
) =>
  DEMO_MODE
    ? Promise.resolve(demoStartTest(versionId, request))
    : apiRequest<StrategyTestView>(`/me/strategies/versions/${encodeURIComponent(versionId)}/tests`, {
        ...me,
        method: 'POST',
        body: request,
      })

export const getTest = (id: string, signal?: AbortSignal) =>
  DEMO_MODE
    ? Promise.resolve(demoTest(id))
    : apiRequest<StrategyTestView>(`/me/strategy-tests/${encodeURIComponent(id)}`, { ...me, signal })

export async function listTests(versionId?: string, signal?: AbortSignal) {
  if (DEMO_MODE) return demoTests().filter((t) => !versionId || t.versionId === versionId)
  const { tests } = await apiRequest<{ tests: StrategyTestView[] }>('/me/strategy-tests', {
    ...me,
    query: { versionId },
    signal,
  })
  return tests
}

export const getDraft = (id: string, signal?: AbortSignal) =>
  apiRequest<StrategyDraftView>(`/me/strategy-drafts/${encodeURIComponent(id)}`, { ...me, signal })

export const discardDraft = (id: string) =>
  apiRequest<StrategyDraftView>(`/me/strategy-drafts/${encodeURIComponent(id)}/discard`, { ...me, method: 'POST' })

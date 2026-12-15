import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  actOnFinding,
  discardDraft,
  getDraft,
  getRun,
  getTest,
  getVersion,
  listRuns,
  listStrategies,
  listFindings,
  listTests,
  renameRun,
  runAction,
  setRunLimits,
  setRunParams,
  startRun,
  startTest,
  strategyAccess,
  type FindingAction,
  type RunAction,
} from '@/services/strategies-service'
import type { Params, RunLimitsDoc } from '@/types/strategies'
import { queryKeys } from './query-keys'

/** Strategies are open to a few accounts first; every other call 404s without access. */
export function useStrategyAccess() {
  return useQuery({
    queryKey: queryKeys.strategyAccess,
    queryFn: ({ signal }) => strategyAccess(signal),
    staleTime: 300_000,
  })
}

export function useStrategies(enabled = true) {
  return useQuery({ queryKey: queryKeys.strategies, queryFn: ({ signal }) => listStrategies(signal), enabled })
}

export function useStrategyRuns(enabled = true) {
  return useQuery({ queryKey: queryKeys.strategyRuns, queryFn: ({ signal }) => listRuns(signal), enabled })
}

export function useStrategyTests(versionId?: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.strategyTests(versionId),
    queryFn: ({ signal }) => listTests(versionId, signal),
    enabled,
    // A test finishes in seconds; keep the list fresh while one is running.
    refetchInterval: (query) => (query.state.data?.some((t) => t.status === 'running') ? 3_000 : false),
  })
}

export function useStrategyVersion(id: string) {
  return useQuery({ queryKey: queryKeys.strategyVersion(id), queryFn: ({ signal }) => getVersion(id, signal) })
}

export function useStrategyRun(id: string) {
  return useQuery({ queryKey: queryKeys.strategyRun(id), queryFn: ({ signal }) => getRun(id, signal) })
}

export function useStrategyTest(id: string) {
  return useQuery({
    queryKey: queryKeys.strategyTest(id),
    queryFn: ({ signal }) => getTest(id, signal),
    refetchInterval: (query) => (query.state.data?.status === 'running' ? 2_000 : false),
  })
}

/** A draft the agent is writing: polled until it is gated, declined or failed. */
export function useStrategyDraft(id: string) {
  return useQuery({
    queryKey: queryKeys.strategyDraft(id),
    queryFn: ({ signal }) => getDraft(id, signal),
    refetchInterval: (query) => (query.state.data?.status === 'drafting' ? 3_000 : false),
  })
}

export function useStartRun() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: startRun,
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.strategyRuns }),
  })
}

export function useStartTest(versionId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (request: Parameters<typeof startTest>[1]) => startTest(versionId, request),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.strategyTests(versionId) }),
  })
}

/** Pause, resume, end, rename, or change an agent's settings or limits; the agent and the list refresh after. */
export function useRunChange(runId: string) {
  const client = useQueryClient()
  const settle = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: queryKeys.strategyRun(runId) }),
      client.invalidateQueries({ queryKey: queryKeys.strategyRuns }),
    ])
  return {
    action: useMutation({ mutationFn: (action: RunAction) => runAction(runId, action), onSettled: settle }),
    params: useMutation({ mutationFn: (params: Params) => setRunParams(runId, params), onSettled: settle }),
    limits: useMutation({ mutationFn: (limits: RunLimitsDoc) => setRunLimits(runId, limits), onSettled: settle }),
    rename: useMutation({ mutationFn: (name: string) => renameRun(runId, name), onSettled: settle }),
  }
}

/** The findings waiting on the user for one agent ("Needs you"). */
export function useRunFindings(runId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.runFindings(runId),
    queryFn: ({ signal }) => listFindings(runId, signal),
    enabled,
  })
}

/** Apply or dismiss one finding; the findings, the agent and the list refresh after. */
export function useFindingAction(runId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ findingId, action }: { findingId: string; action: FindingAction }) =>
      actOnFinding(runId, findingId, action),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.runFindings(runId) }),
        client.invalidateQueries({ queryKey: queryKeys.strategyRun(runId) }),
        client.invalidateQueries({ queryKey: queryKeys.strategyRuns }),
      ]),
  })
}

export function useDiscardDraft(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => discardDraft(id),
    onSuccess: (draft) => client.setQueryData(queryKeys.strategyDraft(id), draft),
  })
}

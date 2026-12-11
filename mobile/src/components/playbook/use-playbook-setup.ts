import { useState } from 'react'
import { useRouter } from 'expo-router'
import { agentNameError, cleanAgentName } from '@/lib/agents'
import { initialParams, limitErrors, paramErrors } from '@/lib/strategies'
import { haptic } from '@/services/haptics'
import { useStartRun } from '@/store/strategies-queries'
import type { Params, RunLimitsDoc, StrategyVersionView } from '@/types/strategies'

/**
 * Everything the user sets before starting an agent from a playbook: its name, settings and
 * limits, each checked here, and the start itself, which opens the new agent.
 */
export function usePlaybookSetup({
  version,
  maxCostBudgetPct,
  testedParams,
  testedAssets,
}: {
  version: StrategyVersionView
  maxCostBudgetPct: number
  testedParams: Params | null
  testedAssets?: string[]
}) {
  const router = useRouter()
  const card = version.card
  const assets = testedAssets?.length ? testedAssets : card.assets.length ? card.assets : version.defaultAssets
  const [params, setParams] = useState<Params>(() => initialParams(version.paramsSchema, testedParams))
  // The default limits follow the assets the agent trades, which a try on history may have changed.
  const [limits, setLimits] = useState<RunLimitsDoc>(() =>
    testedAssets?.length ? { ...version.defaultLimits, allowedAssets: assets } : version.defaultLimits,
  )
  const [name, setName] = useState(card.name)
  const start = useStartRun()
  const nameIssue = agentNameError(name)
  const errors = [
    ...paramErrors(version.paramsSchema, params),
    ...limitErrors(limits, maxCostBudgetPct),
    ...(nameIssue ? [nameIssue] : []),
  ]

  const startAgent = () =>
    start.mutate(
      { versionId: version.id, assets, params, limits, name: cleanAgentName(name) || undefined },
      {
        onSuccess: (runId) => {
          haptic.success()
          router.replace({ pathname: '/agent/[runId]', params: { runId } })
        },
        onError: () => haptic.error(),
      },
    )

  return {
    assets,
    params,
    setParams,
    limits,
    setLimits,
    name,
    setName,
    errors,
    runnable: version.status !== 'draft' && version.status !== 'retired',
    starting: start.isPending,
    startError: start.error?.message ?? null,
    startAgent,
  }
}

export type PlaybookSetup = ReturnType<typeof usePlaybookSetup>

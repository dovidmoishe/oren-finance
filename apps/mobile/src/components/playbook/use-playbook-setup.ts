import { useState } from 'react'
import { useRouter } from 'expo-router'
import { cleanAgentName } from '@/lib/agents'
import { playbookErrors, playbookLimits } from '@/lib/playbook'
import { initialParams } from '@/lib/strategies'
import { haptic } from '@/services/haptics'
import { useStartRun } from '@/store/strategies-queries'
import type { Params, StrategyVersionView } from '@/types/strategies'

/**
 * Everything the user sets before starting an agent from a playbook: its name, settings and
 * limits, each checked here, and the start itself, which opens the new agent.
 */
export function usePlaybookSetup({
  version,
  testedParams,
  testedAssets,
}: {
  version: StrategyVersionView
  testedParams: Params | null
  testedAssets?: string[]
}) {
  const router = useRouter()
  const card = version.card
  const assets = testedAssets?.length ? testedAssets : card.assets.length ? card.assets : version.defaultAssets
  const [params, setParams] = useState<Params>(() => initialParams(version.paramsSchema, testedParams))
  const [limits, setLimits] = useState(() => playbookLimits(version.defaultLimits, testedAssets))
  const [name, setName] = useState(card.name)
  const start = useStartRun()
  const { startErrors, testErrors } = playbookErrors(version.paramsSchema, params, limits, name)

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
    startErrors,
    testErrors,
    runnable: version.status !== 'draft' && version.status !== 'retired',
    starting: start.isPending,
    startError: start.error?.message ?? null,
    startAgent,
  }
}

export type PlaybookSetup = ReturnType<typeof usePlaybookSetup>

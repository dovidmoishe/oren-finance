import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { currentModel, isOffered } from '@/lib/agent-models'
import { getAgentModels, saveAgentModel } from '@/services/agent-service'
import type { AgentModelOption, AgentModelsResponse } from '@/types'
import { useAgentStore } from './agent-store'
import { queryKeys } from './query-keys'

export interface ModelPicker {
  models: AgentModelOption[]
  current: AgentModelOption
  allowance: AgentModelsResponse['allowance']
  saveFailed: boolean
  select: (id: string) => void
  /** Refreshes the allowance left; call as the menu opens. */
  refresh: () => void
}

/**
 * The composer's chat model menu: the server's enabled models, the saved choice and
 * the allowance left. Picking a model sends it with every message and saves it for next
 * time. Undefined while loading, without a wallet, or when the server offers one model.
 */
export function useModelPicker(): ModelPicker | undefined {
  const walletAddress = useAgentStore((s) => s.walletAddress)
  const picked = useAgentStore((s) => s.model)
  const setModel = useAgentStore((s) => s.setModel)
  const client = useQueryClient()
  const query = useQuery({
    queryKey: queryKeys.agentModels(walletAddress ?? ''),
    queryFn: ({ signal }) => getAgentModels(walletAddress ?? '', signal),
    enabled: Boolean(walletAddress),
    staleTime: 60_000,
  })
  const save = useMutation({
    mutationFn: saveAgentModel,
    retry: false,
    onSuccess: (saved) => {
      if (!walletAddress) return
      // The save response has no wallet, so keep the allowance already loaded.
      client.setQueryData<AgentModelsResponse>(queryKeys.agentModels(walletAddress), (previous) => ({
        ...saved,
        allowance: saved.allowance ?? previous?.allowance ?? null,
      }))
    },
  })
  const data = query.data
  const pickedIsOffered = data ? isOffered(data, picked) : true

  useEffect(() => {
    // A model switched off since it was picked would be refused; fall back to the saved choice.
    if (picked && !pickedIsOffered) setModel(undefined)
  }, [picked, pickedIsOffered, setModel])

  const current = data ? currentModel(data, picked) : undefined
  if (!data || data.models.length < 2 || !current) return undefined
  return {
    models: data.models,
    current,
    allowance: data.allowance,
    saveFailed: save.isError,
    select: (id) => {
      setModel(id)
      save.mutate(id)
    },
    refresh: () => void query.refetch(),
  }
}

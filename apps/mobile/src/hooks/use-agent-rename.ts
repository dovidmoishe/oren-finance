import { useState } from 'react'
import { AGENT_NAME_MAX, agentNameError, cleanAgentName } from '@/lib/agents'
import { haptic } from '@/services/haptics'
import { useRunChange } from '@/store/strategies-queries'

/** Inline rename for an agent: edit, check the length, save through `PUT …/name`. */
export function useAgentRename(runId: string, name: string) {
  const { rename } = useRunChange(runId)
  const [draft, setDraft] = useState<string | null>(null)
  const error = draft === null ? null : agentNameError(draft)

  const save = () => {
    if (draft === null || error) return
    const next = cleanAgentName(draft)
    if (next === name) return setDraft(null)
    rename.mutate(next, {
      onSuccess: () => {
        haptic.success()
        setDraft(null)
      },
      onError: () => haptic.error(),
    })
  }

  return {
    editing: draft !== null,
    draft: draft ?? '',
    error: error ?? (rename.error ? rename.error.message : null),
    saving: rename.isPending,
    maxLength: AGENT_NAME_MAX + 10,
    start: () => {
      rename.reset()
      setDraft(name)
    },
    change: setDraft,
    cancel: () => setDraft(null),
    save,
  }
}

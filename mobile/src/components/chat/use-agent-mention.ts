import { useState } from 'react'
import { matchAgents, mentionQuery, stripMention, taggableAgents } from '@/lib/agents'
import { haptic } from '@/services/haptics'
import { useComposerDraft } from '@/store/composer-draft-store'
import { useStrategyAccess, useStrategyRuns } from '@/store/strategies-queries'
import type { AgentTag } from '@/types'

/**
 * Tagging one agent in the composer. Typing "@" (or the @ button) opens a picker of the
 * user's agents that have not ended; picking one drops the typed "@name" and shows a chip,
 * which stays until it is removed or another chat opens.
 * Only accounts with agents switched on see any of it.
 */
export function useAgentMention(text: string, setText: (text: string) => void) {
  const access = useStrategyAccess().data === true
  const runs = useStrategyRuns(access)
  const agents = access ? taggableAgents(runs.data) : []
  const tagged = useComposerDraft((s) => s.tagged)
  const setTagged = useComposerDraft((s) => s.tag)
  const [browsing, setBrowsing] = useState(false)
  const typed = mentionQuery(text)
  const open = agents.length > 0 && (browsing || typed !== null)
  const matches = open ? matchAgents(agents, typed ?? '').slice(0, 6) : []

  return {
    available: agents.length > 0,
    tagged,
    picker: { open: open && matches.length > 0, matches },
    /** The @ button: show every agent, or close the list again. */
    toggle: () => {
      haptic.select()
      setBrowsing((value) => !value)
    },
    pick: (agent: AgentTag) => {
      haptic.select()
      setTagged(agent)
      setBrowsing(false)
      if (typed !== null) setText(stripMention(text))
    },
    remove: () => setTagged(null),
    close: () => setBrowsing(false),
  }
}

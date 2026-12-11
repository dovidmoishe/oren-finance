import { create } from 'zustand'
import type { AgentTag } from '@/types'

interface ComposerDraftState {
  /** Text for the chat composer to pick up once, such as "Buy " from Portfolio. */
  draft: string | null
  /** An agent to tag in the composer, from "Ask {name}". */
  agent: AgentTag | null
  start: (text: string, agent?: AgentTag) => void
  clear: () => void
}

/** UI state only: a starting line, and maybe a tagged agent, handed from another screen to the composer. */
export const useComposerDraft = create<ComposerDraftState>((set) => ({
  draft: null,
  agent: null,
  start: (text, agent) => set({ draft: text, agent: agent ?? null }),
  clear: () => set({ draft: null, agent: null }),
}))

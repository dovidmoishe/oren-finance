import { create } from 'zustand'
import type { AgentTag } from '@/types'

interface ComposerDraftState {
  /** Text for the chat composer to pick up once, such as "Buy " from Portfolio. */
  draft: string | null
  /**
   * The agent tagged in the composer. It stays after a message is sent, so a back-and-forth
   * keeps going to that agent, until the chip is removed or another chat opens.
   */
  tagged: AgentTag | null
  start: (text: string, agent?: AgentTag) => void
  clear: () => void
  tag: (agent: AgentTag | null) => void
}

/** UI state only: a starting line handed from another screen, and the agent the composer is tagging. */
export const useComposerDraft = create<ComposerDraftState>((set) => ({
  draft: null,
  tagged: null,
  start: (text, agent) => set(agent ? { draft: text, tagged: agent } : { draft: text }),
  clear: () => set({ draft: null }),
  tag: (agent) => set({ tagged: agent }),
}))

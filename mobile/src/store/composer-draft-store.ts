import { create } from 'zustand'

interface ComposerDraftState {
  /** Text for the chat composer to pick up once, such as "Buy " from Portfolio. */
  draft: string | null
  start: (text: string) => void
  clear: () => void
}

/** UI state only: a starting line handed from another screen to the chat composer. */
export const useComposerDraft = create<ComposerDraftState>((set) => ({
  draft: null,
  start: (text) => set({ draft: text }),
  clear: () => set({ draft: null }),
}))

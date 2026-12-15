import { useState } from 'react'
import { draftOutdated, reconcileDraft, type SavedDraft } from '@/lib/drafts'

/**
 * A form draft that follows the saved value while the user has not edited it (see
 * `reconcileDraft`). `outdated` is true when edits sit on top of a value that changed since;
 * `reset` takes the saved value.
 */
export function useSavedDraft<T>(saved: T) {
  const [state, setState] = useState<SavedDraft<T>>({ draft: saved, base: saved })
  // Adjusted during render rather than in an effect, so the form never shows the stale draft.
  const next = reconcileDraft(state, saved)
  if (next !== state) setState(next)
  return {
    draft: next.draft,
    setDraft: (draft: T) => setState((s) => ({ ...s, draft })),
    outdated: draftOutdated(next, saved),
    reset: () => setState({ draft: saved, base: saved }),
  }
}

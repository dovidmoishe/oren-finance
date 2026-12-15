/**
 * A form draft of something the server keeps, such as an agent's settings or limits. The draft
 * remembers the saved value it started from (`base`), so a change saved elsewhere (a finding
 * applied, Oren's proposal) can replace an untouched draft without discarding real edits.
 */
export interface SavedDraft<T> {
  draft: T
  base: T
}

/** Equal by value, whatever the key order, as JSON documents. */
export function sameValue(a: unknown, b: unknown) {
  return stableJson(a) === stableJson(b)
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`)
      .join(',')}}`
  return JSON.stringify(value) ?? 'null'
}

/**
 * The draft once the saved value is `saved`: an untouched draft follows it; one with edits is
 * kept, so the user's own changes are never lost, and `draftOutdated` then says so.
 */
export function reconcileDraft<T>(state: SavedDraft<T>, saved: T): SavedDraft<T> {
  if (sameValue(state.base, saved)) return state
  if (sameValue(state.draft, state.base)) return { draft: saved, base: saved }
  return state
}

/** True when the draft has edits made on top of a saved value that has since changed. */
export const draftOutdated = <T>(state: SavedDraft<T>, saved: T) =>
  !sameValue(state.base, saved) && !sameValue(state.draft, state.base)

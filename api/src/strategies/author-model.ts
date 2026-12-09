/**
 * Which model writes a strategy drafted from chat. This is the one place to
 * choose it: the chat model catalog's `resolveAuthorModel` plugs in here, so
 * a chat model marked `canAuthor` writes its own strategies and every other
 * chat model falls back to the default.
 */

/** The cheapest model that passed the 20-thesis benchmark (about $0.07 a strategy). */
export const DEFAULT_AUTHOR_MODEL = 'gpt-5.5';

/** Gateway model ids look like `gpt-5.5` or `claude-opus-5-5`. */
const MODEL_ID = /^[a-z0-9][a-z0-9._/-]{1,63}$/i;

/**
 * The gateway model id that writes the draft. `requested` is a gateway id the
 * server chose (never model or user text); anything else gets the default.
 *
 * Integration: replace the body with the catalog's
 * `resolveAuthorModel(requested) ?? DEFAULT_AUTHOR_MODEL`.
 */
export function authorModelFor(requested?: string | null): string {
  const id = requested?.trim();
  return id && MODEL_ID.test(id) ? id : DEFAULT_AUTHOR_MODEL;
}

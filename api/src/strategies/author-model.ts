import { resolveAuthorModel } from '../agent/models/catalog';

/**
 * Which model writes a strategy drafted from chat. `requested` is the chat
 * model's catalog id (never model or user text): a model marked `canAuthor`
 * writes its own strategies, and every other chat model falls back to the
 * default author.
 */

/** The cheapest model that passed the 20-thesis benchmark (about $0.07 a strategy). */
export const DEFAULT_AUTHOR_MODEL = resolveAuthorModel(null);

export function authorModelFor(requested?: string | null): string {
  return resolveAuthorModel(requested);
}

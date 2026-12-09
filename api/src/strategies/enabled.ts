import type { AppEnv } from '../config/env.schema';

/** The pull request whose preview shows strategies to everyone who can open it. */
export const STRATEGY_PREVIEW_PR = 236;

/** On for everyone: STRATEGY_PAPER_ENABLED, or the PR 236 preview. */
function onForEveryone(env: AppEnv): boolean {
  return (
    !!env.STRATEGY_PAPER_ENABLED ||
    (env.DEPLOYMENT_ENV === 'preview' &&
      env.PREVIEW_PR_NUMBER === STRATEGY_PREVIEW_PR)
  );
}

/** Strategy routes and tools for a signed-in user: on for everyone, or listed in STRATEGY_USERS. */
export function strategiesEnabledFor(
  env: AppEnv,
  userId: string | null | undefined,
): boolean {
  const id = userId?.trim();
  if (!id) return false;
  return onForEveryone(env) || env.STRATEGY_USERS.includes(id);
}

/**
 * The background workers. They only step runs and drafts that exist, and only
 * allowed users can create those, so they run whenever anyone is allowed.
 */
export function strategyWorkersEnabled(env: AppEnv): boolean {
  return onForEveryone(env) || env.STRATEGY_USERS.length > 0;
}

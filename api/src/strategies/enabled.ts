import type { AppEnv } from '../config/env.schema';

/** The pull request whose preview runs the paper lab, as in `src/paper/preview-benchmark.ts`. */
export const STRATEGY_PREVIEW_PR = 142;

/** Strategy routes and paper runs: on with STRATEGY_PAPER_ENABLED, and always on the PR 142 preview. */
export function strategiesEnabled(env: AppEnv): boolean {
  return (
    !!env.STRATEGY_PAPER_ENABLED ||
    (env.DEPLOYMENT_ENV === 'preview' &&
      env.PREVIEW_PR_NUMBER === STRATEGY_PREVIEW_PR)
  );
}

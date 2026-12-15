import { join } from 'node:path';
import { config as dotenv } from 'dotenv';

/**
 * The only reads of `process.env` in the API process. Feature code receives
 * the parsed result as APP_ENV instead.
 */

/** Fills unset variables from `.env` files, as the API always has, and returns process.env. */
export function loadDotenv(): NodeJS.ProcessEnv {
  dotenv({
    path: [
      join(process.cwd(), '.env'),
      join(process.cwd(), 'apps', 'api', '.env'),
    ],
    quiet: true,
  });
  return process.env;
}

/** The raw deployment fields `deploymentCapabilities` validates. */
export interface DeploymentSource {
  DEPLOYMENT_ENV?: unknown;
  NODE_ENV?: unknown;
  PREVIEW_PR_NUMBER?: unknown;
  COMMIT_SHA?: unknown;
}

/**
 * The preview kill switch's inputs, read on every call. Money paths check it
 * without dependency injection so a call that bypasses Nest (or a prototype
 * call in a test) still fails closed in a preview.
 */
export function processDeploymentSource(): DeploymentSource {
  const { DEPLOYMENT_ENV, NODE_ENV, PREVIEW_PR_NUMBER, COMMIT_SHA } =
    process.env;
  return { DEPLOYMENT_ENV, NODE_ENV, PREVIEW_PR_NUMBER, COMMIT_SHA };
}

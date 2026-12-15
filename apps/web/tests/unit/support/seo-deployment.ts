import { vi } from "vitest";

/**
 * Runs `run` as a build for the given deployment. lib/seo.ts reads
 * NEXT_PUBLIC_DEPLOYMENT_ENV when each helper is called, not at import.
 */
export function inDeployment<T>(deployment: string | undefined, run: () => T): T {
  vi.stubEnv("NEXT_PUBLIC_DEPLOYMENT_ENV", deployment);
  try {
    return run();
  } finally {
    vi.unstubAllEnvs();
  }
}

export const production = <T>(run: () => T) => inDeployment("production", run);
export const preview = <T>(run: () => T) => inDeployment("preview", run);

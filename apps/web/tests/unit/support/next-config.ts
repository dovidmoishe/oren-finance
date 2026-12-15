import { vi } from "vitest";
import type { NextConfig } from "next";

/**
 * next.config.ts as built under the given environment. The config reads the
 * environment when it loads, so each call imports a fresh copy. next-intl's
 * plugin is a pass-through here.
 */
export async function loadNextConfig(env: Record<string, string | undefined>): Promise<NextConfig> {
  vi.resetModules();
  vi.unstubAllEnvs();
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  vi.doMock("next-intl/plugin", () => ({ default: () => (config: NextConfig) => config }));
  try {
    return (await import("../../../next.config")).default;
  } finally {
    vi.doUnmock("next-intl/plugin");
    vi.unstubAllEnvs();
  }
}

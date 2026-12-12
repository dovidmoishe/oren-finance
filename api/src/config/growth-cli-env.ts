import { resolveGrowthKey } from './env/growth.env';
import { z } from 'zod';
import { parseEnv, text } from './env-fields';

/** The growth CLI's own variables; it does not need the API's. */
const growthCliEnvSchema = z
  .object({
    NODE_ENV: text(),
    POSTGRES_URL: text(),
    DEPLOYMENT_ENV: text(),
    GROWTH_HASH_KEY: text(),
    GROWTH_GEOIP_DB_PATH: text(),
  })
  .transform(({ NODE_ENV, ...env }) => ({
    ...env,
    GROWTH_HASH_KEY: resolveGrowthKey(
      env.GROWTH_HASH_KEY,
      NODE_ENV === 'production' ? 'production' : env.DEPLOYMENT_ENV,
    ),
  }));

export type GrowthCliEnv = z.output<typeof growthCliEnvSchema>;

export function validateGrowthCliEnv(
  source: Record<string, unknown>,
): GrowthCliEnv {
  return parseEnv(growthCliEnvSchema, source);
}

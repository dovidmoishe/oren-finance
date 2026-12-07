import { z } from 'zod';
import { parseEnv, text } from './env-fields';

/** The growth CLI's own variables; it does not need the API's. */
const growthCliEnvSchema = z.object({
  POSTGRES_URL: text(),
  DEPLOYMENT_ENV: text(),
  GROWTH_HASH_KEY: text(),
  GROWTH_GEOIP_DB_PATH: text(),
});

export type GrowthCliEnv = z.output<typeof growthCliEnvSchema>;

export function validateGrowthCliEnv(
  source: Record<string, unknown>,
): GrowthCliEnv {
  return parseEnv(growthCliEnvSchema, source);
}

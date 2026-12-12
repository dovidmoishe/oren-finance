import { randomBytes } from 'node:crypto';
import {
  InvalidEnvError,
  choice,
  flag,
  integerAtLeast,
  list,
  text,
} from '../env-fields';

/** First-party growth reporting. */
export interface GrowthEnv {
  GROWTH_COLLECT_ENABLED: boolean;
  GROWTH_RAW_RETENTION_DAYS: number;
  GROWTH_IDEMPOTENCY_RETENTION_DAYS: number;
  GROWTH_SESSION_IDLE_MINUTES: number;
  GROWTH_ATTRIBUTION_WINDOW_DAYS: number;
  GROWTH_ATTRIBUTION_MODEL: 'first' | 'last';
  GROWTH_MIN_COMPARISON_SAMPLE: number;
  GROWTH_ROLLUP_INTERVAL_MS: number;
  GROWTH_HASH_KEY: string;
  GROWTH_EXCLUDE_HOSTS: string[];
  /** Record each pageview's country from the request address. The address is not stored. */
  GROWTH_GEOIP_ENABLED: boolean;
  /** A local .mmdb or .mmdb.gz country database. When unset, the API downloads DB-IP Lite monthly. */
  GROWTH_GEOIP_DB_PATH?: string;
}

const growthHosts = () =>
  list().transform((hosts) =>
    hosts.length > 0 ? hosts : ['localhost', '127.0.0.1'],
  );

export const growthFields = {
  GROWTH_COLLECT_ENABLED: flag(true),
  GROWTH_RAW_RETENTION_DAYS: integerAtLeast(1, 30),
  GROWTH_IDEMPOTENCY_RETENTION_DAYS: integerAtLeast(1, 90),
  GROWTH_SESSION_IDLE_MINUTES: integerAtLeast(1, 30),
  GROWTH_ATTRIBUTION_WINDOW_DAYS: integerAtLeast(1, 7),
  GROWTH_ATTRIBUTION_MODEL: choice(
    ['first', 'last'] as const,
    'first',
    () => 'must be first or last',
  ),
  GROWTH_MIN_COMPARISON_SAMPLE: integerAtLeast(1, 30),
  GROWTH_ROLLUP_INTERVAL_MS: integerAtLeast(1, 900_000),
  GROWTH_HASH_KEY: text(),
  GROWTH_EXCLUDE_HOSTS: growthHosts(),
  GROWTH_GEOIP_ENABLED: flag(true),
  GROWTH_GEOIP_DB_PATH: text(),
};

const ephemeralKey = randomBytes(32).toString('hex');

export function resolveGrowthKey(
  key: string | undefined,
  environment: string | undefined,
): string {
  if (environment !== 'production') return key ?? ephemeralKey;
  if (!key || key.length < 32 || new Set(key).size < 8) {
    throw new InvalidEnvError(
      'GROWTH_HASH_KEY requires a random secret in production (32+ characters)',
    );
  }
  return key;
}

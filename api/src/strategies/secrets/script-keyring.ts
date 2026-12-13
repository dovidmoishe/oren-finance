import { z } from 'zod';
import { parseEnv } from '../../config/env-fields';
import {
  resolveStrategyKeyring,
  strategySecretsFields,
} from '../../config/env/strategy-secrets.env';
import type { StrategyKeyring } from './envelope';

/**
 * The keyring for a script that seals rows outside the API. It reads the
 * fields the API's config reads, so a blank line copied from `.env.example`
 * counts as unset, and it always asks for real keys: the public development
 * key must never seal rows in a shared database. Throws InvalidEnvError.
 */
export function scriptStrategyKeyring(
  source: Record<string, unknown>,
): StrategyKeyring {
  const fields = parseEnv(z.object(strategySecretsFields), source);
  return resolveStrategyKeyring(
    fields.STRATEGY_DATA_KEYS,
    fields.STRATEGY_DATA_KEY_ACTIVE,
    'production',
  );
}

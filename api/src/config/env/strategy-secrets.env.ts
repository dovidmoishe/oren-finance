import { createHash } from 'node:crypto';
import {
  parseKeyring,
  type StrategyKeyring,
} from '../../strategies/secrets/envelope';
import { flag, InvalidEnvError, text } from '../env-fields';

/** Encryption at rest for private strategy code and theses (`src/strategies/secrets`). */
export interface StrategySecretsEnv {
  /** Master keys that wrap each owner's data key. Parsed from STRATEGY_DATA_KEYS. */
  STRATEGY_KEYRING: StrategyKeyring;
  /**
   * Refuse private strategy text still stored as plaintext. Turn on once the
   * legacy rows are sealed (`StrategySecretsMaintenance.sealLegacy`).
   */
  STRATEGY_SECRETS_REQUIRE_SEALED: boolean;
}

export const strategySecretsFields = {
  /** `id:base64(32 bytes)` entries, comma-separated. Keep retired ids until rewrapped. */
  STRATEGY_DATA_KEYS: text(),
  /** The id that wraps new owner keys. Defaults to the first listed. */
  STRATEGY_DATA_KEY_ACTIVE: text(),
  STRATEGY_SECRETS_REQUIRE_SEALED: flag(false),
};

/**
 * Used only for local development and tests without STRATEGY_DATA_KEYS. Derived
 * from a public phrase: it protects nothing and must never wrap real data.
 */
export const DEVELOPMENT_STRATEGY_KEYS = `dev:${createHash('sha256')
  .update('oren-development-strategy-key-not-for-production')
  .digest('base64')}`;

/** The keyring, or InvalidEnvError. Messages never include key material. */
export function resolveStrategyKeyring(
  configured: string | undefined,
  activeId: string | undefined,
  environment: string | undefined,
): StrategyKeyring {
  const deployed = environment !== 'development' && environment !== 'test';
  if (configured === undefined && deployed)
    throw new InvalidEnvError(
      'STRATEGY_DATA_KEYS is required in production and preview (id:base64 of 32 random bytes)',
    );
  try {
    const ring = parseKeyring(
      configured ?? DEVELOPMENT_STRATEGY_KEYS,
      activeId,
    );
    if (deployed) {
      const dev = parseKeyring(DEVELOPMENT_STRATEGY_KEYS, undefined).active.key;
      if ([...ring.keys.values()].some((entry) => entry.key.equals(dev)))
        throw new Error(
          'cannot include the public development key in production or preview',
        );
    }
    return ring;
  } catch (error) {
    throw new InvalidEnvError(
      `STRATEGY_DATA_KEYS ${error instanceof Error ? error.message : 'is invalid'}`,
    );
  }
}

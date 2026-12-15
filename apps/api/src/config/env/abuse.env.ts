import { InvalidEnvError, text } from '../env-fields';

/** Shared client limiter (api/src/abuse). */
export interface AbuseEnv {
  /**
   * HMAC key for client limiter keys (network, device, fingerprint, agent), so
   * raw values are never stored. At least 32 characters; required in production.
   */
  CLIENT_LIMIT_SECRET: string;
}

const MIN_LENGTH = 32;

/**
 * Used only outside production when CLIENT_LIMIT_SECRET is unset, like the
 * permissive CORS default: local work and PR previews run without extra setup.
 * Previews are short-lived, gated and have their own database.
 */
export const DEVELOPMENT_CLIENT_LIMIT_SECRET =
  'oren-development-client-limit-secret-not-for-production';

export const abuseFields = {
  CLIENT_LIMIT_SECRET: text(),
};

/** The secret to use, or InvalidEnvError. Messages never include the value. */
export function resolveClientLimitSecret(
  configured: string | undefined,
  environment: string | undefined,
): string {
  if (configured === undefined) {
    if (environment === 'production')
      throw new InvalidEnvError(
        'CLIENT_LIMIT_SECRET is required in production (32+ random characters)',
      );
    return DEVELOPMENT_CLIENT_LIMIT_SECRET;
  }
  if (configured.length < MIN_LENGTH)
    throw new InvalidEnvError(
      `CLIENT_LIMIT_SECRET must be at least ${MIN_LENGTH} characters`,
    );
  if (
    environment === 'production' &&
    configured === DEVELOPMENT_CLIENT_LIMIT_SECRET
  )
    throw new InvalidEnvError(
      'CLIENT_LIMIT_SECRET must not be the development default in production',
    );
  return configured;
}

import { z } from 'zod';
import type { AppEnv, SolanaNetwork } from './env.schema';
import {
  baseUrl,
  choice,
  InvalidEnvError,
  list,
  parseEnv,
  requiredText,
  strictFlag,
  text,
} from './env-fields';

/**
 * The signer gate runs as its own process with a restricted environment. It
 * validates only what it needs, never the API's variables.
 */
const signerGateEnvSchema = z
  .object({
    SIGNER_GATE_ENABLED: strictFlag(),
    SIGNER_GATE_PORT: text().transform((value, ctx) => {
      const port = Number(value ?? '3001');
      if (Number.isInteger(port) && port >= 1 && port <= 65535) return port;
      ctx.addIssue({ code: 'custom', message: 'is not a valid port' });
      return z.NEVER;
    }),
    SIGNER_GATE_API_TOKEN: requiredText(),
    SIGNER_GATE_PUBLIC: strictFlag(),
    SIGNER_GATE_ALLOWED_USERS: list(),
    PRIVY_APP_ID: requiredText(),
    PRIVY_APP_SECRET: requiredText(),
    SIGNER_GATE_API_PUBLIC_KEY: requiredText(),
    SIGNER_GATE_PRIVATE_KEY: requiredText(),
    SIGNER_GATE_QUORUM_ID: requiredText(),
    SIGNER_GATE_POLICY_ID: requiredText(),
    SIGNER_GATE_POLICY_OWNER_ID: requiredText(),
    SIGNER_GATE_POLICY_HASH: requiredText(),
    SIGNER_GATE_BUYS_ENABLED: strictFlag(),
    SIGNER_GATE_SELLS_ENABLED: strictFlag(),
    SIGNER_GATE_GAS_SPONSORSHIP: strictFlag(),
    PRIVY_GAS_SIMULATION_PAYER: text(),
    POSTGRES_URL: requiredText(),
    ALCHEMY_API_KEY: requiredText(),
    SOLANA_NETWORK: choice<SolanaNetwork>(
      ['mainnet', 'devnet'],
      'mainnet',
      (value) => `must be "mainnet" or "devnet", got "${value}"`,
    ),
    JUPITER_API_KEY: text(),
    TOKENS_API_BASE_URL: baseUrl('https://api.tokens.xyz'),
    TOKENS_API_KEY: requiredText(),
  })
  .transform((env) => {
    if (env.SIGNER_GATE_API_TOKEN.length < 32)
      throw new InvalidEnvError('Signer gate API token is too short');
    if (env.SIGNER_GATE_ALLOWED_USERS.includes('*'))
      throw new InvalidEnvError(
        'Use SIGNER_GATE_PUBLIC=true instead of a wildcard allowlist',
      );
    if (!env.SIGNER_GATE_PUBLIC && env.SIGNER_GATE_ALLOWED_USERS.length === 0)
      throw new InvalidEnvError(
        'Signer gate requires SIGNER_GATE_ALLOWED_USERS or SIGNER_GATE_PUBLIC=true',
      );
    if (env.SIGNER_GATE_GAS_SPONSORSHIP && !env.PRIVY_GAS_SIMULATION_PAYER)
      throw new InvalidEnvError(
        'Signer gate sponsorship requires PRIVY_GAS_SIMULATION_PAYER',
      );
    if (new URL(env.POSTGRES_URL).username !== 'oren_signer_gate')
      throw new InvalidEnvError(
        'Signer gate requires its restricted database role',
      );
    return env;
  });

export type SignerGateEnv = z.output<typeof signerGateEnvSchema>;

/** The API settings the gate's shared clients (Alchemy, Jupiter, Tokens) read. */
export type SignerGateClientEnv = Pick<
  AppEnv,
  | 'ALCHEMY_API_KEY'
  | 'SOLANA_NETWORK'
  | 'JUPITER_API_KEY'
  | 'JUPITER_MAX_RPS'
  | 'TOKENS_API_BASE_URL'
  | 'TOKENS_API_KEY'
>;

export function validateSignerGateEnv(
  source: Record<string, unknown>,
): SignerGateEnv {
  // Checked first so a non-production host fails with the reason that matters.
  if (source.DEPLOYMENT_ENV !== 'production')
    throw new InvalidEnvError('The signer gate runs only in production');
  return parseEnv(signerGateEnvSchema, source);
}

/** The gate allows itself one Jupiter request per second. */
export function signerGateClientEnv(env: SignerGateEnv): SignerGateClientEnv {
  return {
    ALCHEMY_API_KEY: env.ALCHEMY_API_KEY,
    SOLANA_NETWORK: env.SOLANA_NETWORK,
    JUPITER_API_KEY: env.JUPITER_API_KEY,
    JUPITER_MAX_RPS: 1,
    TOKENS_API_BASE_URL: env.TOKENS_API_BASE_URL,
    TOKENS_API_KEY: env.TOKENS_API_KEY,
  };
}

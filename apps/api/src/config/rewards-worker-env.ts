import { PublicKey } from '@solana/web3.js';
import { z } from 'zod';
import type { SolanaNetwork } from './env.schema';
import {
  baseUrl,
  bps,
  choice,
  InvalidEnvError,
  list,
  parseEnv,
  requiredText,
  requireSet,
  strictFlag,
  text,
} from './env-fields';

/**
 * The rewards worker and operator CLI run as their own process with a
 * worker-only `.env.rewards`. They validate only what they need, never the
 * API's variables, and the API never receives the treasury keys.
 */
const rewardsWorkerEnvSchema = z.object({
  /** A login limited to the reward tables and the fills they rank. */
  REWARDS_DATABASE_URL: requiredText(),
  WEEKLY_REWARDS_ENABLED: strictFlag(),
  /** Read once at boot; restart the worker to change it. */
  REWARDS_PAYOUTS_ENABLED: strictFlag(),
  /** First approved Monday, YYYY-MM-DD. */
  REWARDS_FIRST_WEEK: text(),
  /** Approved transferable stock mints, comma-separated. Frozen per week. */
  REWARDS_STOCK_MINTS: list(),
  REWARDS_ALERT_EMAIL: text(),
  SENVIOK_API_KEY: text(),
  SENVIOK_FROM: text(),
  /** Oren's own Privy app, used to recheck that the recipient still owns the wallet. */
  PRIVY_APP_ID: text(),
  PRIVY_APP_SECRET: text(),
  REWARDS_PRIVY_APP_ID: text(),
  REWARDS_PRIVY_APP_SECRET: text(),
  REWARDS_WALLET_ID: text(),
  REWARDS_WALLET_ADDRESS: text(),
  REWARDS_OWNER_ID: text(),
  REWARDS_SIGNER_ID: text(),
  REWARDS_POLICY_ID: text(),
  REWARDS_POLICY_SHA256: text(),
  REWARDS_AUTHORIZATION_KEY: text(),
  ALCHEMY_API_KEY: text(),
  SOLANA_NETWORK: choice<SolanaNetwork>(
    ['mainnet', 'devnet'],
    'mainnet',
    (value) => `must be "mainnet" or "devnet", got "${value}"`,
  ),
  JUPITER_API_URL: baseUrl('https://api.jup.ag/swap/v1'),
  JUPITER_API_KEY: text(),
  /**
   * How far a payout quote may exceed $5 at the median recent Oren fill price
   * before the worker refuses to sign it. Default 2500 (25%).
   */
  REWARDS_MAX_QUOTE_PREMIUM_BPS: bps(2500),
});

export type RewardsWorkerEnv = z.output<typeof rewardsWorkerEnvSchema>;

export function validateRewardsWorkerEnv(
  source: Record<string, unknown>,
): RewardsWorkerEnv {
  return parseEnv(rewardsWorkerEnvSchema, source);
}

/** What the settlement loop needs once rewards are on. */
export interface RewardsCampaignSettings {
  firstWeek: Date;
  mints: string[];
}

/** What signing and reconciling a payout needs. Present only with REWARDS_PAYOUTS_ENABLED. */
export interface TreasurySettings {
  privyAppId: string;
  privyAppSecret: string;
  treasuryAppId: string;
  treasuryAppSecret: string;
  walletId: string;
  walletAddress: string;
  ownerId: string;
  signerId: string;
  policyId: string;
  policySha256: string;
  authorizationKey: string;
  alchemyApiKey: string;
  solanaNetwork: SolanaNetwork;
  jupiterApiUrl: string;
  jupiterApiKey?: string;
  maxQuotePremiumBps: number;
}

/** A UTC Monday written as YYYY-MM-DD. */
export function parseMonday(value: string | undefined): Date {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new InvalidEnvError('Supply a UTC Monday as YYYY-MM-DD');
  const date = new Date(`${value}T00:00:00Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCDay() !== 1 ||
    date.toISOString().slice(0, 10) !== value
  )
    throw new InvalidEnvError('Invalid UTC Monday');
  return date;
}

/** Canonical, de-duplicated mint addresses. Throws on anything that is not a public key. */
export function parseMints(values: readonly string[]): string[] {
  try {
    return [...new Set(values.map((v) => new PublicKey(v).toBase58()))];
  } catch {
    throw new InvalidEnvError('REWARDS_STOCK_MINTS has an invalid mint');
  }
}

export function campaignSettings(
  env: RewardsWorkerEnv,
): RewardsCampaignSettings {
  requireSet(env, ['REWARDS_FIRST_WEEK', 'REWARDS_ALERT_EMAIL']);
  const mints = parseMints(env.REWARDS_STOCK_MINTS);
  if (!mints.length)
    throw new InvalidEnvError('REWARDS_STOCK_MINTS is required');
  return { firstWeek: parseMonday(env.REWARDS_FIRST_WEEK), mints };
}

export function treasurySettings(env: RewardsWorkerEnv): TreasurySettings {
  requireSet(env, [
    'PRIVY_APP_ID',
    'PRIVY_APP_SECRET',
    'REWARDS_PRIVY_APP_ID',
    'REWARDS_PRIVY_APP_SECRET',
    'REWARDS_WALLET_ID',
    'REWARDS_WALLET_ADDRESS',
    'REWARDS_OWNER_ID',
    'REWARDS_SIGNER_ID',
    'REWARDS_POLICY_ID',
    'REWARDS_POLICY_SHA256',
    'REWARDS_AUTHORIZATION_KEY',
    'ALCHEMY_API_KEY',
  ]);
  // requireSet above proved each of these is a non-empty string.
  const value = (key: keyof RewardsWorkerEnv) => env[key] as string;
  try {
    new PublicKey(value('REWARDS_WALLET_ADDRESS'));
  } catch {
    throw new InvalidEnvError('REWARDS_WALLET_ADDRESS is not a public key');
  }
  return {
    privyAppId: value('PRIVY_APP_ID'),
    privyAppSecret: value('PRIVY_APP_SECRET'),
    treasuryAppId: value('REWARDS_PRIVY_APP_ID'),
    treasuryAppSecret: value('REWARDS_PRIVY_APP_SECRET'),
    walletId: value('REWARDS_WALLET_ID'),
    walletAddress: value('REWARDS_WALLET_ADDRESS'),
    ownerId: value('REWARDS_OWNER_ID'),
    signerId: value('REWARDS_SIGNER_ID'),
    policyId: value('REWARDS_POLICY_ID'),
    policySha256: value('REWARDS_POLICY_SHA256'),
    authorizationKey: value('REWARDS_AUTHORIZATION_KEY'),
    alchemyApiKey: value('ALCHEMY_API_KEY'),
    solanaNetwork: env.SOLANA_NETWORK,
    jupiterApiUrl: env.JUPITER_API_URL,
    jupiterApiKey: env.JUPITER_API_KEY,
    maxQuotePremiumBps: env.REWARDS_MAX_QUOTE_PREMIUM_BPS,
  };
}

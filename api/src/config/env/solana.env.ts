import { z } from 'zod';
import { DEFAULT_VAULT_PROGRAM_ID } from '../constants';
import {
  baseUrl,
  choice,
  flag,
  integerAtLeast,
  requiredText,
  text,
} from '../env-fields';

export type SolanaNetwork = 'mainnet' | 'devnet';

/** Solana RPC, token data, the vault program and Gloam private balances. */
export interface SolanaEnv {
  TOKENS_API_BASE_URL: string;
  TOKENS_API_KEY: string;
  ALCHEMY_API_KEY: string;
  ALCHEMY_SOLANA_WS_URL?: string;
  SOLANA_NETWORK: SolanaNetwork;
  VAULT_PROGRAM_ID: string;
  /** When false, vault prepare/confirm routes return 503. Defaults to false until the program is deployed. */
  VAULT_PROGRAM_LIVE: boolean;
  /** When false, the private balance routes answer 404 and the app hides the feature. */
  PRIVATE_BALANCE_ENABLED: boolean;
  /** Where Gloam's Solana endpoints live. The forwarder appends /api/solana/{rpc,spr,relay}. */
  GLOAM_SOLANA_BASE_URL: string;
  /**
   * Gloam partner API key (gloam_live_... or gloam_test_...). Server-side only:
   * the forwarder adds it to relay sends and confirmed adds are reported with
   * it, so private balance activity counts to Oren's partner account.
   */
  GLOAM_PARTNER_API_KEY?: string;
  /** Most USDC one add to a private balance can move. */
  PRIVATE_BALANCE_MAX_ADD_USDC: number;
}

const gloamPartnerKey = () =>
  text().transform((value, ctx) => {
    if (!value || /^gloam_(live|test)_[A-Za-z0-9_-]+$/.test(value))
      return value;
    ctx.addIssue({
      code: 'custom',
      message: 'must be a Gloam API key (gloam_live_... or gloam_test_...)',
    });
    return z.NEVER;
  });

/** An https origin with no path, so the forwarder's fixed sub-paths cannot be redirected. */
const gloamBaseUrl = () =>
  text().transform((value, ctx) => {
    if (!value) return 'https://www.gloam.trade';
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      ctx.addIssue({ code: 'custom', message: 'must be a URL' });
      return z.NEVER;
    }
    if (
      url.protocol !== 'https:' ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'must be an https origin with no path',
      });
      return z.NEVER;
    }
    return url.origin;
  });

export const solanaFields = {
  TOKENS_API_BASE_URL: baseUrl('https://api.tokens.xyz'),
  TOKENS_API_KEY: requiredText(),
  ALCHEMY_API_KEY: requiredText(),
  SOLANA_NETWORK: choice<SolanaNetwork>(
    ['mainnet', 'devnet'],
    'mainnet',
    (value) => `must be "mainnet" or "devnet", got "${value}"`,
  ),
  ALCHEMY_SOLANA_WS_URL: text(),
  VAULT_PROGRAM_ID: text().transform(
    (value) => value || DEFAULT_VAULT_PROGRAM_ID,
  ),
  VAULT_PROGRAM_LIVE: flag(false),
  PRIVATE_BALANCE_ENABLED: flag(false),
  GLOAM_SOLANA_BASE_URL: gloamBaseUrl(),
  GLOAM_PARTNER_API_KEY: gloamPartnerKey(),
  PRIVATE_BALANCE_MAX_ADD_USDC: integerAtLeast(1, 1000),
};

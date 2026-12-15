import { Logger } from '@nestjs/common';
import type { PlatformFeeConfig } from '../platform-fee-config';
import {
  baseUrl,
  bps,
  choice,
  flag,
  list,
  optionalPositiveNumber,
  positiveNumber,
  text,
} from '../env-fields';

const logger = new Logger('Config');

/**
 * How market swaps are routed.
 * - jupiter: Jupiter only (default, pre-Titan behaviour)
 * - shadow:  quote Jupiter + Titan, log the comparison, always execute Jupiter
 * - best:    execute the better quote net of estimated network fees; Jupiter
 *            on any Titan problem
 */
export type SwapRouterMode = 'jupiter' | 'shadow' | 'best';

const SWAP_ROUTER_MODES: readonly SwapRouterMode[] = [
  'jupiter',
  'shadow',
  'best',
];

const DEFAULT_TITAN_API_URL = 'https://portal.api.titan.exchange';
export const DEFAULT_TITAN_MAX_PRICE_DEVIATION_BPS = 100;

/** Keyless api.jup.ag is limited to 0.5 rps; a free key gets 1 rps. */
export const JUPITER_KEYLESS_RPS = 0.5;
export const JUPITER_KEYED_RPS = 1;

const DEFAULT_JUPITER_API_URL = 'https://api.jup.ag/swap/v1';

/** Swap routing (Jupiter, Titan) and the platform fee. */
export interface TradingEnv {
  PLATFORM_FEE_BPS?: number;
  PLATFORM_FEE_CONFIG?: PlatformFeeConfig;
  PLATFORM_FEE_USDC_ACCOUNT?: string;
  PLATFORM_FEE_OWNER?: string;
  PLATFORM_FEE_CONFIG_INVALID?: boolean;
  TITAN_PLATFORM_FEE_ENABLED?: boolean;
  JUPITER_API_URL?: string;
  JUPITER_TRIGGER_API_URL?: string;
  JUPITER_TRACKING_ACCOUNT?: string;
  /** Optional Jupiter Developer Platform key, sent as `x-api-key`. */
  JUPITER_API_KEY?: string;
  /** Client-side Jupiter request budget (shared by quote, swap and trigger). */
  JUPITER_MAX_RPS: number;
  /** Server-only Titan Portal key. Unset = Titan disabled (kill switch). */
  TITAN_API_KEY?: string;
  TITAN_API_URL: string;
  /** Client-side Titan request budget. Titan is skipped (not queued) when spent. */
  TITAN_MAX_RPS: number;
  /**
   * Extra program ids allowed in Titan-built transactions, on top of the
   * built-in allowlist (comma-separated base58).
   */
  TITAN_EXTRA_PROGRAM_IDS: string[];
  /**
   * Titan rejects routes that deviate more than this from its reference
   * price (Titan's own default is 1000 = 10%). Oren default: 100 (1%).
   */
  TITAN_MAX_PRICE_DEVIATION_BPS: number;
  SWAP_ROUTER_MODE: SwapRouterMode;
}

/**
 * lite-api.jup.ag is being retired; api.jup.ag serves the same paths.
 * Rewrite a stale explicit override instead of letting swaps break.
 */
export function migrateJupiterUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const trimmed = url.replace(/\/$/, '');
  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname === 'lite-api.jup.ag') {
      parsed.hostname = 'api.jup.ag';
      const migrated = parsed.toString().replace(/\/$/, '');
      logger.warn(
        `${trimmed} uses the retired lite-api.jup.ag host; using ${migrated} instead. Update the env var.`,
      );
      return migrated;
    }
  } catch {
    // Leave malformed values for the client to surface.
  }
  return trimmed;
}

export const platformFeeFields = {
  PLATFORM_FEE_BPS: text(),
  PLATFORM_FEE_USDC_ACCOUNT: text(),
  PLATFORM_FEE_OWNER: text(),
  PLATFORM_FEE_CONFIG_INVALID: flag(false),
  TITAN_PLATFORM_FEE_ENABLED: flag(false),
};

export const swapRoutingFields = {
  JUPITER_API_URL: text().transform(
    (value) => migrateJupiterUrl(value) ?? DEFAULT_JUPITER_API_URL,
  ),
  JUPITER_TRIGGER_API_URL: text().transform(migrateJupiterUrl),
  JUPITER_TRACKING_ACCOUNT: text(),
  JUPITER_API_KEY: text(),
  JUPITER_MAX_RPS: optionalPositiveNumber(),
  TITAN_API_KEY: text(),
  TITAN_API_URL: baseUrl(DEFAULT_TITAN_API_URL),
  TITAN_MAX_RPS: positiveNumber(1),
  TITAN_EXTRA_PROGRAM_IDS: list(),
  TITAN_MAX_PRICE_DEVIATION_BPS: bps(DEFAULT_TITAN_MAX_PRICE_DEVIATION_BPS),
  SWAP_ROUTER_MODE: choice<SwapRouterMode>(
    SWAP_ROUTER_MODES,
    'jupiter',
    (value) => `must be one of ${SWAP_ROUTER_MODES.join(', ')}, got "${value}"`,
  ),
};

import { z } from 'zod';
import { deploymentCapabilities } from './deployment';
import { platformFeeConfig } from './platform-fee-config';
import { InvalidEnvError, parseEnv } from './env-fields';
import {
  abuseFields,
  resolveClientLimitSecret,
  type AbuseEnv,
} from './env/abuse.env';
import {
  resolveGrowthKey,
  growthFields,
  type GrowthEnv,
} from './env/growth.env';
import {
  checkDelegatedTrades,
  mcpDelegationFields,
  mcpOAuthFields,
  type McpEnv,
} from './env/mcp.env';
import {
  notificationFields,
  type NotificationsEnv,
} from './env/notifications.env';
import {
  checkGasSponsorship,
  privyFields,
  type PrivyEnv,
} from './env/privy.env';
import {
  observabilityFields,
  type ObservabilityEnv,
} from './env/observability.env';
import { paperFields, type PaperEnv } from './env/paper.env';
import { providerFields, type ProvidersEnv } from './env/providers.env';
import {
  resolveCorsOrigin,
  serverFields,
  type ServerEnv,
} from './env/server.env';
import { solanaFields, type SolanaEnv } from './env/solana.env';
import { loadDotenv } from './env/source';
import {
  JUPITER_KEYED_RPS,
  JUPITER_KEYLESS_RPS,
  platformFeeFields,
  swapRoutingFields,
  type TradingEnv,
} from './env/trading.env';
import {
  resolveStrategyKeyring,
  strategySecretsFields,
  type StrategySecretsEnv,
} from './env/strategy-secrets.env';
import { telegramFields, type TelegramEnv } from './env/telegram.env';
import { xCardFields, type XCardEnv } from './env/x-card.env';

export type { LogLevel } from './env/server.env';
export type { SolanaNetwork } from './env/solana.env';
export type { SwapRouterMode } from './env/trading.env';
export {
  DEFAULT_TITAN_MAX_PRICE_DEVIATION_BPS,
  migrateJupiterUrl,
} from './env/trading.env';
export { resolveCorsOrigin } from './env/server.env';

/** The API's validated environment, composed from one interface per domain. */
export interface AppEnv
  extends
    ServerEnv,
    SolanaEnv,
    PrivyEnv,
    TradingEnv,
    McpEnv,
    ProvidersEnv,
    NotificationsEnv,
    GrowthEnv,
    PaperEnv,
    XCardEnv,
    TelegramEnv,
    AbuseEnv,
    StrategySecretsEnv,
    ObservabilityEnv {}

/**
 * Raw environment fields. Cross-field rules and derived values are applied in
 * `appEnvSchema` below.
 */
const appEnvFields = z.object({
  ...serverFields,
  ...mcpOAuthFields,
  ...solanaFields,
  ...privyFields,
  ...platformFeeFields,
  ...mcpDelegationFields,
  ...swapRoutingFields,
  ...providerFields,
  ...notificationFields,
  ...growthFields,
  ...paperFields,
  ...xCardFields,
  ...telegramFields,
  ...abuseFields,
  ...strategySecretsFields,
  ...observabilityFields,
});

type AppEnvFields = z.output<typeof appEnvFields>;

function deployment(fields: AppEnvFields) {
  try {
    return deploymentCapabilities(fields);
  } catch (error) {
    throw new InvalidEnvError(
      error instanceof Error ? error.message : 'Invalid deployment metadata',
    );
  }
}

/** The API's whole environment: parse once at boot with `loadAppEnv`. */
export const appEnvSchema = appEnvFields.transform((fields): AppEnv => {
  // Raw deployment fields are replaced by the validated capabilities below.
  const {
    DEPLOYMENT_ENV: _deploymentEnv,
    PREVIEW_PR_NUMBER: _prNumber,
    COMMIT_SHA: _commitSha,
    DOMAIN,
    CORS_ORIGIN,
    STRATEGY_DATA_KEYS,
    STRATEGY_DATA_KEY_ACTIVE,
    ...values
  } = fields;
  const capabilities = deployment(fields);
  checkGasSponsorship(fields, capabilities.environment);
  checkDelegatedTrades(fields, capabilities.environment);
  const platformFee = platformFeeConfig(fields);
  const feeBps = fields.PLATFORM_FEE_BPS ?? '0';
  const delegated = fields.MCP_DELEGATED_TRADES_ENABLED;
  return {
    ...values,
    DEPLOYMENT_ENV: capabilities.environment,
    PREVIEW_PR_NUMBER: capabilities.prNumber,
    COMMIT_SHA: capabilities.commitSha,
    CORS_ORIGIN: resolveCorsOrigin(
      {
        configured: CORS_ORIGIN,
        appOrigin: fields.MCP_APP_ORIGIN,
        domain: DOMAIN,
      },
      capabilities.environment,
    ),
    CLIENT_LIMIT_SECRET: resolveClientLimitSecret(
      fields.CLIENT_LIMIT_SECRET,
      capabilities.environment,
    ),
    STRATEGY_KEYRING: resolveStrategyKeyring(
      STRATEGY_DATA_KEYS,
      STRATEGY_DATA_KEY_ACTIVE,
      capabilities.environment,
    ),
    GROWTH_HASH_KEY: resolveGrowthKey(
      fields.GROWTH_HASH_KEY,
      capabilities.environment,
    ),
    PLATFORM_FEE_BPS: platformFee?.bps ?? 0,
    PLATFORM_FEE_CONFIG: platformFee,
    PLATFORM_FEE_CONFIG_INVALID:
      !platformFee &&
      (fields.PLATFORM_FEE_CONFIG_INVALID ||
        !/^\d+$/.test(feeBps) ||
        Number(feeBps) !== 0),
    MCP_DELEGATED_BUYS_ENABLED: delegated && fields.MCP_DELEGATED_BUYS_ENABLED,
    MCP_DELEGATED_SELLS_ENABLED:
      delegated && fields.MCP_DELEGATED_SELLS_ENABLED,
    MCP_DELEGATED_TRADES_PUBLIC:
      delegated && fields.MCP_DELEGATED_TRADES_PUBLIC,
    JUPITER_MAX_RPS:
      fields.JUPITER_MAX_RPS ??
      (fields.JUPITER_API_KEY ? JUPITER_KEYED_RPS : JUPITER_KEYLESS_RPS),
  };
});

/** Parses an environment source. Throws InvalidEnvError listing every problem. */
export function validateEnv(source: Record<string, unknown>): AppEnv {
  return parseEnv(appEnvSchema, source);
}

let loaded: AppEnv | undefined;

/**
 * The API's validated environment, parsed once per process. Loads `.env`
 * from the working directory (or `apps/api/.env` from the repo root) first; set
 * variables win over the file. Provided to Nest as APP_ENV.
 */
export function loadAppEnv(): AppEnv {
  loaded ??= validateEnv(loadDotenv());
  return loaded;
}

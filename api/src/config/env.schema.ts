import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { config as dotenv } from 'dotenv';
import { z } from 'zod';
import { deploymentCapabilities } from './deployment';
import { DEFAULT_VAULT_PROGRAM_ID } from './constants';
import {
  platformFeeConfig,
  type PlatformFeeConfig,
} from './platform-fee-config';
import {
  baseUrl,
  bps,
  choice,
  flag,
  integerAtLeast,
  InvalidEnvError,
  list,
  optionalPositiveNumber,
  parseEnv,
  positiveNumber,
  requiredText,
  text,
} from './env-fields';

export type SolanaNetwork = 'mainnet' | 'devnet';

const LOG_LEVELS = [
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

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
const JUPITER_KEYLESS_RPS = 0.5;
const JUPITER_KEYED_RPS = 1;
/** Change only after the route-level Privy proof and signing path are reviewed. */
// Runtime owner allowlists and independent gate flags still default to off.
const DELEGATED_SIGNING_READY = true;

const DEFAULT_JUPITER_API_URL = 'https://api.jup.ag/swap/v1';
const DEFAULT_DRIP_API_BASE_URL = 'https://dripstack.com';
const DEFAULT_DRIP_REQUEST_TIMEOUT_MS = 12_000;

export interface AppEnv {
  DEPLOYMENT_ENV?: 'production' | 'development' | 'preview';
  PREVIEW_PR_NUMBER?: number | null;
  COMMIT_SHA?: string | null;
  PORT: number;
  CORS_ORIGIN: string;
  POSTGRES_URL: string;
  TOKENS_API_BASE_URL: string;
  TOKENS_API_KEY: string;
  ALCHEMY_API_KEY: string;
  SOLANA_NETWORK: SolanaNetwork;
  PRIVY_APP_ID?: string;
  PRIVY_APP_SECRET?: string;
  /** Native sponsorship is opt-in and applies only to eligible reviewed trades. */
  PRIVY_REVIEWED_GAS_SPONSORSHIP?: boolean;
  PRIVY_MCP_GAS_SPONSORSHIP?: boolean;
  /** Public funded system account used ONLY for unsigned fee-free simulations. */
  PRIVY_GAS_SIMULATION_PAYER?: string;
  PLATFORM_FEE_BPS?: number;
  PLATFORM_FEE_CONFIG?: PlatformFeeConfig;
  PLATFORM_FEE_USDC_ACCOUNT?: string;
  PLATFORM_FEE_OWNER?: string;
  PLATFORM_FEE_CONFIG_INVALID?: boolean;
  TITAN_PLATFORM_FEE_ENABLED?: boolean;
  MCP_DELEGATED_TRADES_ENABLED: boolean;
  MCP_DELEGATED_BUYS_ENABLED: boolean;
  MCP_DELEGATED_SELLS_ENABLED: boolean;
  MCP_DELEGATED_TRADES_ALLOWED_USERS: string[];
  /** Lets every signed-in user enroll; grant terms and dollar limits still apply. */
  MCP_DELEGATED_TRADES_PUBLIC: boolean;
  MCP_DELEGATED_MAX_PER_TRADE_USD: number;
  MCP_DELEGATED_MAX_DAILY_USD: number;
  PRIVY_MCP_SIGNER_QUORUM_ID?: string;
  PRIVY_MCP_SIGNER_POLICY_ID?: string;
  PRIVY_MCP_SIGNER_PRIVATE_KEY?: string;
  SIGNER_GATE_URL?: string;
  SIGNER_GATE_API_TOKEN?: string;
  PRIVY_POLICY_ADMIN_QUORUM_ID?: string;
  ALCHEMY_SOLANA_WS_URL?: string;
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
  DUNE_API_KEY?: string;
  DUNE_API_BASE_URL: string;
  DUNE_UPLOAD_NAMESPACE?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL: string;
  ANTHROPIC_API_KEY?: string;
  BITGET_API_BASE_URL: string;
  BITGET_REQUEST_TIMEOUT_MS: number;
  /** Server-side Drip integration switch. */
  DRIP_ENABLED: boolean;
  /** Signed-in app access; keep separate from the provider integration switch. */
  DRIP_PUBLIC_RESEARCH_ENABLED: boolean;
  /** Server-only. Sent as `Authorization: Bearer`. Never returned to clients. */
  DRIP_API_KEY?: string;
  DRIP_API_BASE_URL: string;
  DRIP_REQUEST_TIMEOUT_MS: number;
  SENVIOK_API_KEY?: string;
  SENVIOK_FROM?: string;
  /**
   * When "true", every opted-in user with a verified email receives the
   * Morning Brief. NOTIFICATION_PILOT_USERS is not consulted. Unset or any
   * other value leaves briefs off.
   */
  MORNING_BRIEF_ENABLED?: string;
  PRICE_ALERTS_ENABLED?: string;
  /**
   * When "true", price alerts are available to every signed-in user with a
   * verified email. Unset or any other value keeps the pilot allowlist.
   * Defaults to off. Does not affect Morning Brief.
   */
  PRICE_ALERTS_PUBLIC?: string;
  TOKENS_ALERT_TIMESTAMPS_VERIFIED?: string;
  /** Comma-separated mints, or "*" for every tradable catalog variant. */
  NOTIFICATION_ALERT_MINTS?: string;
  /** Seconds a last trade may age before a quote is ignored. Default 120. */
  NOTIFICATION_QUOTE_MAX_TRADE_AGE_SECONDS?: string;
  NOTIFICATION_REDIS_URL?: string;
  NOTIFICATION_APP_ORIGIN?: string;
  NOTIFICATION_API_ORIGIN?: string;
  NOTIFICATION_UNSUBSCRIBE_SECRET?: string;
  NOTIFICATION_TOKENS_PER_MINUTE?: string;
  NOTIFICATION_EMAIL_PER_MINUTE?: string;
  NOTIFICATION_PILOT_USERS?: string;
  NOTIFICATION_FIXTURE_MODE?: string;
  NOTIFICATION_FIXTURE_RECIPIENT?: string;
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
  /**
   * Operator mailbox for the SEC EDGAR User-Agent. Unset or invalid disables
   * company-facts fetches. Do not invent an address.
   */
  SEC_CONTACT_EMAIL?: string;
  /**
   * Server-only keys for published values on the official US macro calendar.
   * Release dates need none. BLS works without a key at a lower daily limit;
   * without BEA_API_KEY or CENSUS_API_KEY, GDP, PCE, and retail sales show
   * dates without values.
   */
  BLS_API_KEY?: string;
  BEA_API_KEY?: string;
  CENSUS_API_KEY?: string;
  GROWTH_COLLECT_ENABLED: boolean;
  GROWTH_RAW_RETENTION_DAYS: number;
  GROWTH_IDEMPOTENCY_RETENTION_DAYS: number;
  GROWTH_SESSION_IDLE_MINUTES: number;
  GROWTH_ATTRIBUTION_WINDOW_DAYS: number;
  GROWTH_ATTRIBUTION_MODEL: 'first' | 'last';
  GROWTH_MIN_COMPARISON_SAMPLE: number;
  GROWTH_ROLLUP_INTERVAL_MS: number;
  GROWTH_HASH_KEY?: string;
  GROWTH_EXCLUDE_HOSTS: string[];
  /** Record each pageview's country from the request address. The address is not stored. */
  GROWTH_GEOIP_ENABLED: boolean;
  /** A local .mmdb or .mmdb.gz country database. When unset, the API downloads DB-IP Lite monthly. */
  GROWTH_GEOIP_DB_PATH?: string;
  /** How many reverse-proxy hops may set X-Forwarded-For. Never stored. */
  TRUST_PROXY_HOPS: number;
  NODE_ENV?: string;
  /** pino level for API logs. Default info. */
  LOG_LEVEL: LogLevel;
  /** Process-manager hints: SEC fetches run only in a single worker process. */
  NODE_APP_INSTANCE?: string;
  WEB_CONCURRENCY?: string;
  /** MCP OAuth stays off unless exactly "true"; see createMcpOAuthRuntime. */
  MCP_OAUTH_ENABLED?: string;
  MCP_OAUTH_ISSUER?: string;
  MCP_APP_ORIGIN?: string;
  MCP_OAUTH_STORAGE_KEY?: string;
  MCP_OAUTH_COOKIE_KEYS?: string;
  MCP_OAUTH_JWKS?: string;
}

const PRIVY_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SEC_EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const logger = new Logger('Config');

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

/**
 * Browser origins allowed by the general CORS handler. Outside production an
 * unset value keeps the permissive `*` default for local work. In production
 * `*` is never used: fall back to the app origin (MCP_APP_ORIGIN, then
 * https://DOMAIN, which Caddy already serves) and warn, so a deploy without an
 * explicit CORS_ORIGIN keeps working while still being locked to the app.
 */
export function resolveCorsOrigin(
  settings: {
    configured: string | undefined;
    appOrigin: string | undefined;
    domain: string | undefined;
  },
  environment: string | undefined,
): string {
  const { configured, appOrigin, domain } = settings;
  if (environment !== 'production') return configured ?? '*';
  if (configured && configured !== '*') return configured;

  const candidate = appOrigin ?? (domain ? `https://${domain}` : undefined);
  if (!candidate)
    throw new InvalidEnvError(
      'CORS_ORIGIN must name the app origin in production (or set MCP_APP_ORIGIN or DOMAIN)',
    );
  let origin: string;
  try {
    origin = new URL(candidate).origin;
  } catch {
    throw new InvalidEnvError(
      `Cannot derive a CORS origin from "${candidate}"`,
    );
  }
  if (origin === 'null')
    throw new InvalidEnvError(
      `Cannot derive a CORS origin from "${candidate}"`,
    );
  logger.warn(
    `CORS_ORIGIN is ${configured ? '"*"' : 'unset'} in production; allowing only ${origin}. Set CORS_ORIGIN explicitly.`,
  );
  return origin;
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

/** Unset or invalid disables SEC fetches rather than failing boot. */
const secContactEmail = () =>
  text().transform((value) =>
    value && value.length <= 254 && SEC_EMAIL.test(value) ? value : undefined,
  );

const growthHosts = () =>
  list().transform((hosts) =>
    hosts.length > 0 ? hosts : ['localhost', '127.0.0.1'],
  );

/**
 * Raw environment fields. Cross-field rules and derived values are applied in
 * `appEnvSchema` below.
 */
const appEnvFields = z.object({
  // Read raw: deploymentCapabilities applies its own rules to these.
  DEPLOYMENT_ENV: z.unknown().optional(),
  NODE_ENV: text(),
  PREVIEW_PR_NUMBER: z.unknown().optional(),
  COMMIT_SHA: z.unknown().optional(),
  PORT: text().transform((value, ctx) => {
    const port = Number(value ?? 3000);
    if (Number.isFinite(port) && port > 0) return port;
    ctx.addIssue({ code: 'custom', message: `is invalid: ${value}` });
    return z.NEVER;
  }),
  CORS_ORIGIN: text(),
  DOMAIN: text(),
  MCP_APP_ORIGIN: text(),
  MCP_OAUTH_ENABLED: text(),
  MCP_OAUTH_ISSUER: text(),
  MCP_OAUTH_STORAGE_KEY: text(),
  MCP_OAUTH_COOKIE_KEYS: text(),
  MCP_OAUTH_JWKS: text(),
  POSTGRES_URL: requiredText(),
  TOKENS_API_BASE_URL: baseUrl('https://api.tokens.xyz'),
  TOKENS_API_KEY: requiredText(),
  ALCHEMY_API_KEY: requiredText(),
  SOLANA_NETWORK: choice<SolanaNetwork>(
    ['mainnet', 'devnet'],
    'mainnet',
    (value) => `must be "mainnet" or "devnet", got "${value}"`,
  ),
  PRIVY_APP_ID: text(),
  PRIVY_APP_SECRET: text(),
  PRIVY_REVIEWED_GAS_SPONSORSHIP: flag(false),
  PRIVY_MCP_GAS_SPONSORSHIP: flag(false),
  PRIVY_GAS_SIMULATION_PAYER: text(),
  PLATFORM_FEE_BPS: text(),
  PLATFORM_FEE_USDC_ACCOUNT: text(),
  PLATFORM_FEE_OWNER: text(),
  PLATFORM_FEE_CONFIG_INVALID: flag(false),
  TITAN_PLATFORM_FEE_ENABLED: flag(false),
  MCP_DELEGATED_TRADES_ENABLED: flag(false),
  MCP_DELEGATED_BUYS_ENABLED: flag(false),
  MCP_DELEGATED_SELLS_ENABLED: flag(false),
  MCP_DELEGATED_TRADES_ALLOWED_USERS: list(),
  MCP_DELEGATED_TRADES_PUBLIC: flag(false),
  MCP_DELEGATED_MAX_PER_TRADE_USD: positiveNumber(25),
  MCP_DELEGATED_MAX_DAILY_USD: positiveNumber(50),
  PRIVY_MCP_SIGNER_QUORUM_ID: text(),
  PRIVY_MCP_SIGNER_POLICY_ID: text(),
  PRIVY_MCP_SIGNER_PRIVATE_KEY: text(),
  SIGNER_GATE_URL: text(),
  SIGNER_GATE_API_TOKEN: text(),
  PRIVY_POLICY_ADMIN_QUORUM_ID: text(),
  ALCHEMY_SOLANA_WS_URL: text(),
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
  DUNE_API_KEY: text(),
  DUNE_API_BASE_URL: baseUrl('https://api.dune.com/api/v1'),
  DUNE_UPLOAD_NAMESPACE: text(),
  OPENAI_API_KEY: text(),
  OPENAI_MODEL: text().transform((value) => value || 'gpt-5-mini'),
  ANTHROPIC_API_KEY: text(),
  BITGET_API_BASE_URL: baseUrl('https://api.bitget.com'),
  BITGET_REQUEST_TIMEOUT_MS: integerAtLeast(1, 8000),
  DRIP_ENABLED: flag(false),
  DRIP_PUBLIC_RESEARCH_ENABLED: flag(false),
  DRIP_API_KEY: text(),
  DRIP_API_BASE_URL: baseUrl(DEFAULT_DRIP_API_BASE_URL),
  DRIP_REQUEST_TIMEOUT_MS: integerAtLeast(1, DEFAULT_DRIP_REQUEST_TIMEOUT_MS),
  SENVIOK_API_KEY: text(),
  SENVIOK_FROM: text(),
  MORNING_BRIEF_ENABLED: text(),
  PRICE_ALERTS_ENABLED: text(),
  PRICE_ALERTS_PUBLIC: text(),
  TOKENS_ALERT_TIMESTAMPS_VERIFIED: text(),
  NOTIFICATION_ALERT_MINTS: text(),
  NOTIFICATION_QUOTE_MAX_TRADE_AGE_SECONDS: text(),
  NOTIFICATION_REDIS_URL: text(),
  NOTIFICATION_APP_ORIGIN: text(),
  NOTIFICATION_API_ORIGIN: text(),
  NOTIFICATION_UNSUBSCRIBE_SECRET: text(),
  NOTIFICATION_TOKENS_PER_MINUTE: text(),
  NOTIFICATION_EMAIL_PER_MINUTE: text(),
  NOTIFICATION_PILOT_USERS: text(),
  NOTIFICATION_FIXTURE_MODE: text(),
  NOTIFICATION_FIXTURE_RECIPIENT: text(),
  VAULT_PROGRAM_ID: text().transform(
    (value) => value || DEFAULT_VAULT_PROGRAM_ID,
  ),
  VAULT_PROGRAM_LIVE: flag(false),
  PRIVATE_BALANCE_ENABLED: flag(false),
  GLOAM_SOLANA_BASE_URL: gloamBaseUrl(),
  GLOAM_PARTNER_API_KEY: gloamPartnerKey(),
  PRIVATE_BALANCE_MAX_ADD_USDC: integerAtLeast(1, 1000),
  SEC_CONTACT_EMAIL: secContactEmail(),
  LOG_LEVEL: choice(
    LOG_LEVELS,
    'info',
    (value) => `must be one of ${LOG_LEVELS.join(', ')}, got "${value}"`,
  ),
  NODE_APP_INSTANCE: text(),
  WEB_CONCURRENCY: text(),
  BLS_API_KEY: text(),
  BEA_API_KEY: text(),
  CENSUS_API_KEY: text(),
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
  TRUST_PROXY_HOPS: integerAtLeast(0, 1),
});

type AppEnvFields = z.output<typeof appEnvFields>;

function requireSet(fields: AppEnvFields, keys: (keyof AppEnvFields)[]) {
  const missing = keys.filter((key) => !fields[key]);
  if (missing.length > 0)
    throw new InvalidEnvError(
      `Missing required environment variable: ${missing.join(', ')}`,
    );
}

function checkGasSponsorship(
  fields: AppEnvFields,
  environment: AppEnv['DEPLOYMENT_ENV'],
) {
  if (
    !fields.PRIVY_REVIEWED_GAS_SPONSORSHIP &&
    !fields.PRIVY_MCP_GAS_SPONSORSHIP
  )
    return;
  if (environment === 'preview' || fields.SOLANA_NETWORK !== 'mainnet')
    throw new InvalidEnvError(
      'Trade gas sponsorship requires a non-preview mainnet deployment',
    );
  requireSet(fields, ['PRIVY_APP_ID', 'PRIVY_APP_SECRET']);
  const payer = fields.PRIVY_GAS_SIMULATION_PAYER;
  if (!payer || !PRIVY_ADDRESS.test(payer))
    throw new InvalidEnvError(
      'Trade gas sponsorship requires PRIVY_GAS_SIMULATION_PAYER',
    );
}

function checkDelegatedTrades(
  fields: AppEnvFields,
  environment: AppEnv['DEPLOYMENT_ENV'],
) {
  if (!fields.MCP_DELEGATED_TRADES_ENABLED) return;
  const users = fields.MCP_DELEGATED_TRADES_ALLOWED_USERS;
  if (environment === 'preview')
    throw new InvalidEnvError(
      'Delegated trades cannot be enabled in a PR preview',
    );
  if (fields.MCP_OAUTH_ENABLED !== 'true')
    throw new InvalidEnvError('Delegated trades require MCP OAuth');
  if (users.includes('*'))
    throw new InvalidEnvError(
      'Use MCP_DELEGATED_TRADES_PUBLIC=true instead of a wildcard allowlist',
    );
  if (!fields.MCP_DELEGATED_TRADES_PUBLIC && users.length === 0)
    throw new InvalidEnvError(
      'Delegated trades require an explicit user allowlist or MCP_DELEGATED_TRADES_PUBLIC=true',
    );
  requireSet(fields, [
    'PRIVY_MCP_SIGNER_QUORUM_ID',
    'PRIVY_MCP_SIGNER_PRIVATE_KEY',
    'PRIVY_POLICY_ADMIN_QUORUM_ID',
    'SIGNER_GATE_URL',
    'SIGNER_GATE_API_TOKEN',
  ]);
  if (!DELEGATED_SIGNING_READY)
    throw new InvalidEnvError(
      'Delegated signing is blocked pending funded Jupiter proof and rollout',
    );
  if (new URL(fields.POSTGRES_URL).username !== 'oren_api_runtime')
    throw new InvalidEnvError(
      'Delegated trades require the restricted API database role',
    );
}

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
 * from the working directory (or `api/.env` from the repo root) first; set
 * variables win over the file. Provided to Nest as APP_ENV.
 */
export function loadAppEnv(): AppEnv {
  loaded ??= validateEnv(loadDotenv());
  return loaded;
}

/** Fills unset variables from `.env` files, as the API always has, and returns process.env. */
function loadDotenv(): NodeJS.ProcessEnv {
  dotenv({
    path: [join(process.cwd(), '.env'), join(process.cwd(), 'api', '.env')],
    quiet: true,
  });
  return process.env;
}

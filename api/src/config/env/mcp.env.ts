import {
  flag,
  InvalidEnvError,
  list,
  positiveNumber,
  requireSet,
  text,
} from '../env-fields';

/** Change only after the route-level Privy proof and signing path are reviewed. */
// Runtime owner allowlists and independent gate flags still default to off.
const DELEGATED_SIGNING_READY = true;

/** MCP OAuth and delegated (signer-grant) trading. */
export interface McpEnv {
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
  /** MCP OAuth stays off unless exactly "true"; see createMcpOAuthRuntime. */
  MCP_OAUTH_ENABLED?: string;
  MCP_OAUTH_ISSUER?: string;
  MCP_APP_ORIGIN?: string;
  MCP_OAUTH_STORAGE_KEY?: string;
  MCP_OAUTH_COOKIE_KEYS?: string;
  MCP_OAUTH_JWKS?: string;
}

export const mcpOAuthFields = {
  MCP_APP_ORIGIN: text(),
  MCP_OAUTH_ENABLED: text(),
  MCP_OAUTH_ISSUER: text(),
  MCP_OAUTH_STORAGE_KEY: text(),
  MCP_OAUTH_COOKIE_KEYS: text(),
  MCP_OAUTH_JWKS: text(),
};

export const mcpDelegationFields = {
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
};

export function checkDelegatedTrades(
  fields: {
    MCP_DELEGATED_TRADES_ENABLED: boolean;
    MCP_DELEGATED_TRADES_ALLOWED_USERS: string[];
    MCP_DELEGATED_TRADES_PUBLIC: boolean;
    MCP_OAUTH_ENABLED?: string;
    PRIVY_MCP_SIGNER_QUORUM_ID?: string;
    PRIVY_MCP_SIGNER_PRIVATE_KEY?: string;
    PRIVY_POLICY_ADMIN_QUORUM_ID?: string;
    SIGNER_GATE_URL?: string;
    SIGNER_GATE_API_TOKEN?: string;
    POSTGRES_URL: string;
  },
  environment: string | undefined,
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

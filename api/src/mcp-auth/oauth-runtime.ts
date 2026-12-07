import type Provider from 'oidc-provider';
import { createMcpOAuthAdapter } from './oauth-adapter';
import type { Database } from '../database/database.provider';
import type { AppEnv } from '../config/env.schema';
import { TRADE_CONNECTION_TTL_MS } from './grant-duration';

export interface McpOAuthRuntime {
  provider: Provider;
  issuer: string;
  appOrigin: string;
  resource: string;
}

/** Let oidc-provider scope its interaction cookie to the API callback. */
export function mcpInteractionUrl(issuer: string, uid: string): string {
  return `${issuer}/interaction/${encodeURIComponent(uid)}?launch=1`;
}

/** Preserve the OAuth issuer mount when serving RFC 8414 path discovery. */
export function mountPathBasedDiscoveryAtIssuer(request: {
  url: string;
  baseUrl: string;
  originalUrl: string;
}): void {
  request.url = '/.well-known/oauth-authorization-server';
  request.baseUrl = '/oauth';
  request.originalUrl = `/oauth${request.url}`;
}

export type McpClientKind = 'claude' | 'cursor' | 'codex' | 'grok' | 'terminal';

// Pinned public metadata shared by Grok Bot and Cursor's connector backend.
const GROK_CLIENT_ID = 'https://cursor.com/oauth/mcp-client.json';
const GROK_CALLBACKS = [
  'https://www.cursor.com/agents/mcp/oauth/callback',
  'https://www.cursor.com/bot/mcp/oauth/callback',
  'https://grok.com/connectors-oauth-exchange-code/',
  'http://localhost:8787/callback',
  'http://127.0.0.1:8787/callback',
];

const FIXED_REDIRECTS = new Map<string, McpClientKind>([
  ['https://claude.ai/api/mcp/auth_callback', 'claude'],
  ['http://localhost:8787/callback', 'cursor'],
  ['cursor://anysphere.cursor-mcp/oauth/callback', 'cursor'],
  ['https://www.cursor.com/agents/mcp/oauth/callback', 'cursor'],
  ['https://www.cursor.com/bot/mcp/oauth/callback', 'grok'],
  ['https://grok.com/connectors-oauth-exchange-code/', 'grok'],
]);

/** Plain http://127.0.0.1[:port] callback; returns its path. */
function loopbackPath(value: string): string | undefined {
  let redirect: URL;
  try {
    redirect = new URL(value);
  } catch {
    // Not a URL, so not an allowed loopback callback.
    return undefined;
  }
  if (
    redirect.protocol !== 'http:' ||
    redirect.hostname !== '127.0.0.1' ||
    redirect.username ||
    redirect.password ||
    redirect.search ||
    redirect.hash
  )
    return undefined;
  return redirect.pathname;
}

// Codex: /callback[/<callback id>]. Oren Terminal: /oren-terminal/callback/<id>.
const CODEX_PATH = /^\/callback(?:\/[A-Za-z0-9_-]{8,128})?$/;
const TERMINAL_PATH = /^\/oren-terminal\/callback\/[A-Za-z0-9_-]{8,128}$/;

export function mcpRedirectKind(value: string): McpClientKind | undefined {
  const fixed = FIXED_REDIRECTS.get(value);
  if (fixed) return fixed;
  const path = loopbackPath(value);
  if (path === undefined) return undefined;
  if (TERMINAL_PATH.test(path)) return 'terminal';
  if (CODEX_PATH.test(path)) return 'codex';
  return undefined;
}

/** Only the Oren Terminal may chat with Oren's hosted agent. */
export function clientMayUseAgent(redirectUris?: readonly string[]): boolean {
  return mcpClientKind(redirectUris) === 'terminal';
}

export function isSupportedMcpRedirect(value: string): boolean {
  return mcpRedirectKind(value) !== undefined;
}

/**
 * Accept the published Grok Bot bundle, whose loopback URLs overlap with
 * other clients. All other registrations must belong to a single family.
 */
export function mcpClientKind(
  redirectUris?: readonly string[],
): McpClientKind | undefined {
  if (!redirectUris?.length) return undefined;
  if (
    redirectUris.length === GROK_CALLBACKS.length &&
    GROK_CALLBACKS.every((uri) => redirectUris.includes(uri))
  )
    return 'grok';
  if (redirectUris.length > 4) return undefined;
  const kinds = new Set(redirectUris.map(mcpRedirectKind));
  if (kinds.size !== 1) return undefined;
  return [...kinds][0];
}

/**
 * Supported clients may prepare trades. Every trade still needs either browser
 * review or an owner-signed, budget-limited delegation grant.
 */
export function clientMayPrepareTrades(
  redirectUris?: readonly string[],
): boolean {
  return mcpClientKind(redirectUris) !== undefined;
}

/** Execution also requires explicit consent and an active delegation. */
export const clientMayExecuteTrades = clientMayPrepareTrades;

export type McpOAuthEnv = Partial<
  Pick<
    AppEnv,
    | 'NODE_ENV'
    | 'MCP_OAUTH_ENABLED'
    | 'MCP_OAUTH_ISSUER'
    | 'MCP_APP_ORIGIN'
    | 'MCP_OAUTH_STORAGE_KEY'
    | 'MCP_OAUTH_COOKIE_KEYS'
    | 'MCP_OAUTH_JWKS'
    | 'MCP_DELEGATED_TRADES_ENABLED'
  >
>;

/** Disabled by default; partial configuration must fail startup, not weaken auth. */
export async function createMcpOAuthRuntime(
  db: Database,
  env: McpOAuthEnv,
): Promise<McpOAuthRuntime | undefined> {
  if (env.MCP_OAUTH_ENABLED !== 'true') return undefined;
  const executeScopeEnabled = env.MCP_DELEGATED_TRADES_ENABLED === true;
  const issuer = env.MCP_OAUTH_ISSUER?.trim();
  const appOrigin = env.MCP_APP_ORIGIN?.trim();
  const storageKey = Buffer.from(env.MCP_OAUTH_STORAGE_KEY ?? '', 'base64');
  const cookieKeys = (env.MCP_OAUTH_COOKIE_KEYS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const jwksJson = env.MCP_OAUTH_JWKS;
  if (
    !issuer ||
    !appOrigin ||
    storageKey.length < 32 ||
    cookieKeys.length < 2 ||
    cookieKeys.some((key) => key.length < 32) ||
    !jwksJson
  )
    throw new Error('MCP OAuth configuration is incomplete');
  const issuerUrl = new URL(issuer);
  const appUrl = new URL(appOrigin);
  if (
    issuerUrl.search ||
    issuerUrl.hash ||
    issuerUrl.username ||
    issuerUrl.password ||
    appUrl.search ||
    appUrl.hash ||
    appUrl.username ||
    appUrl.password
  )
    throw new Error('MCP OAuth URLs must be plain origins');
  const local =
    env.NODE_ENV !== 'production' && issuerUrl.hostname === 'localhost';
  if (
    (issuerUrl.protocol !== 'https:' && !local) ||
    appUrl.protocol !== 'https:'
  )
    throw new Error('MCP OAuth requires HTTPS');
  if (issuerUrl.pathname !== '/oauth' || appUrl.pathname !== '/')
    throw new Error('Unexpected MCP OAuth origin path');
  const resource = `${issuerUrl.origin}/mcp`;
  const jwks = JSON.parse(jwksJson) as { keys: Record<string, unknown>[] };
  if (!Array.isArray(jwks.keys) || jwks.keys.length < 1)
    throw new Error('MCP OAuth signing key is missing');
  const {
    default: OidcProvider,
    errors,
    interactionPolicy,
  } = await import('oidc-provider');
  const policy = interactionPolicy.base();
  // A callback is not app attestation. Require Oren's consent on each new
  // authorization, including existing native registrations labelled "web".
  // Resuming this same interaction after our consent POST must still complete.
  policy
    .get('consent')!
    .checks.add(
      new interactionPolicy.Check(
        'oren_connection_consent',
        'each agent connection requires explicit Oren consent',
        'consent_required',
        ({ oidc }) => !oidc.result?.consent,
      ),
    );
  const provider = new OidcProvider(issuer, {
    adapter: createMcpOAuthAdapter(db, storageKey),
    jwks,
    clients: [
      {
        client_id: GROK_CLIENT_ID,
        application_type: 'native',
        redirect_uris: GROK_CALLBACKS,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      },
    ],
    cookies: { keys: cookieKeys },
    pkce: { required: () => true },
    responseTypes: ['code'],
    // Claude includes MCP permissions in dynamic client metadata. The provider
    // validates that metadata against this list and also checks these scopes
    // against the OP grant during consent.
    scopes: [
      'openid',
      'oren.read',
      'oren.trade.prepare',
      ...(executeScopeEnabled ? ['oren.trade.execute'] : []),
      'oren.agent',
      'offline_access',
    ],
    clientAuthMethods: ['none'],
    rotateRefreshToken: true,
    issueRefreshToken: () => true,
    ttl: {
      AccessToken: 600,
      // oidc-provider takes seconds. Same lifetime as trade consent and the resource gate.
      RefreshToken: TRADE_CONNECTION_TTL_MS / 1000,
      Grant: TRADE_CONNECTION_TTL_MS / 1000,
    },
    findAccount: (_context, accountId) => ({
      accountId,
      claims: () => ({ sub: accountId }),
    }),
    interactions: {
      policy,
      url: (_context, interaction) =>
        mcpInteractionUrl(issuer, interaction.uid),
    },
    features: {
      devInteractions: { enabled: false },
      registration: { enabled: true, initialAccessToken: false },
      resourceIndicators: {
        enabled: true,
        getResourceServerInfo: (_context, requested) => {
          if (requested !== resource) throw new errors.InvalidTarget();
          return {
            scope: `oren.read oren.trade.prepare${executeScopeEnabled ? ' oren.trade.execute' : ''} oren.agent`,
            audience: resource,
            accessTokenTTL: 600,
          };
        },
        defaultResource: () => resource,
      },
    },
    extraClientMetadata: {
      properties: ['oren_client_policy'],
      validator: (context, _key, _value, metadata) => {
        if (!context) return;
        if (
          !mcpClientKind(metadata.redirect_uris) ||
          metadata.token_endpoint_auth_method !== 'none' ||
          metadata.response_types?.join(' ') !== 'code' ||
          !metadata.grant_types?.includes('authorization_code')
        )
          throw new errors.InvalidClientMetadata('Unsupported MCP client');
      },
    },
  });
  provider.proxy = true;
  return { provider, issuer, appOrigin: appUrl.origin, resource };
}

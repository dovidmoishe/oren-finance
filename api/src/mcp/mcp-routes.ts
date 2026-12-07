import type { Request } from 'express';

/**
 * MCP and OAuth routes live at the API root, outside the /api prefix, because
 * MCP clients and RFC 8414/9728 discovery expect these exact URLs.
 */
export const MCP_ROOT_ROUTES = [
  '.well-known/oauth-protected-resource/mcp',
  '.well-known/oauth-authorization-server/oauth',
  '.well-known/oauth-authorization-server/oauth/{*path}',
  'mcp',
  'mcp/{*path}',
  'oauth',
  'oauth/{*path}',
];

/** oidc-provider parses its own bodies under these prefixes. */
const OAUTH_PROVIDER_PREFIXES = [
  '/oauth',
  '/.well-known/oauth-authorization-server/oauth',
];

/** These send their own CORS headers and answer their own preflights. */
const BROWSER_CORS_PREFIXES = [
  '/mcp/delegation',
  '/mcp/intents',
  '/oauth/interaction',
  '/oauth/connections',
];

/** Resource routes whose GET/POST replies never carried CORS headers. */
const RESOURCE_PATHS = [
  '/mcp',
  '/mcp/agent',
  '/.well-known/oauth-protected-resource/mcp',
];

function under(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

function normalized(path: string): string {
  return path.toLowerCase().replace(/(.)\/+$/, '$1');
}

/** Whether the app's JSON and form parsers must leave this body alone. */
export function mcpOwnsBody(path: string): boolean {
  const route = normalized(path);
  return (
    under(route, '/mcp') ||
    OAUTH_PROVIDER_PREFIXES.some((prefix) => under(route, prefix))
  );
}

/**
 * Whether the global CORS handler must skip this request, which keeps the
 * headers these routes sent when they were mounted ahead of it: browser
 * routes and oidc-provider set their own, and resource GET/POST replies had
 * none. Preflights to the resource paths still get the global answer.
 */
export function mcpOwnsCors(req: Pick<Request, 'path' | 'method'>): boolean {
  const route = normalized(req.path);
  if (
    [...BROWSER_CORS_PREFIXES, ...OAUTH_PROVIDER_PREFIXES].some((prefix) =>
      under(route, prefix),
    )
  )
    return true;
  return (
    RESOURCE_PATHS.includes(route) &&
    ['GET', 'HEAD', 'POST'].includes(req.method)
  );
}

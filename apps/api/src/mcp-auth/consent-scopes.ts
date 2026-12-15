const AGENT_SCOPE = 'oren.agent';

export interface McpConsentScopeOptions {
  /** Whether delegated trade execution is switched on for this server. */
  executeEnabled: boolean;
  /** Whether this client may chat with Oren's agent (the Oren Terminal only). */
  agentAllowed: boolean;
}

/**
 * Splits a requested scope into what consent grants and what it declines.
 * OAuth identity/refresh scopes never become MCP resource permissions.
 *
 * Clients such as Cursor request every advertised scope, including the
 * Terminal-only agent scope. That scope is declined rather than refusing the
 * whole connection; any other unknown scope still refuses it.
 */
export function mcpConsentScopes(
  scope: string,
  { executeEnabled, agentAllowed }: McpConsentScopeOptions,
) {
  const requested = [...new Set(scope.split(/\s+/).filter(Boolean))];
  const resource = [
    'oren.read',
    'oren.trade.prepare',
    ...(executeEnabled ? ['oren.trade.execute'] : []),
    AGENT_SCOPE,
  ];
  const allowed = new Set(['openid', 'offline_access', ...resource]);
  if (requested.some((value) => !allowed.has(value))) return undefined;
  const declinedScopes: string[] = agentAllowed
    ? []
    : requested.filter((value) => value === AGENT_SCOPE);
  const granted = requested.filter((value) => !declinedScopes.includes(value));
  const resourceScopes = granted.filter((value) => resource.includes(value));
  if (!resourceScopes.length) return undefined;
  return {
    requested,
    resourceScopes,
    oidcScopes: granted.filter(
      (value) =>
        value === 'openid' ||
        value === 'offline_access' ||
        resource.includes(value),
    ),
    declinedScopes,
  };
}

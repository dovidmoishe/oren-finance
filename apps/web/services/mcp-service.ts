import { requestUrl } from "./api-client";
import { mcpApiOrigin } from "./mcp-api-origin";
import type { GrantSpendLimits } from "./mcp-grant-settings";
import type { TradingPermission } from "./mcp-trading-status";

/**
 * The OAuth and MCP routes live at the API origin, outside its `/api` prefix.
 * Every call still goes through the shared request, so it keeps the read
 * timeout, `ApiError`, and the rule that mutations are never retried.
 */

/** Thrown when this deployment has no API origin for agent connections. */
export class McpUnavailableError extends Error {
  constructor() {
    super("Agent connections are unavailable here.");
    this.name = "McpUnavailableError";
  }
}

function mcpUrl(path: string) {
  const origin = mcpApiOrigin();
  if (!origin) throw new McpUnavailableError();
  return new URL(path, `${origin}/`);
}

function bearer(token: string) {
  return { Authorization: `Bearer ${token}` };
}

export type McpConnection = {
  clientKind?: string | null;
  nativeClient?: boolean;
  grantId: string;
  clientId: string;
  wallet: string;
  scopes: string;
  createdAt: string;
  tradeConsentExpiresAt?: string;
};

export function listMcpConnections(token: string, signal?: AbortSignal) {
  return requestUrl<McpConnection[]>(mcpUrl("oauth/connections"), { headers: bearer(token), cache: "no-store", signal });
}

export function revokeMcpConnection(token: string, grantId: string) {
  return requestUrl<unknown>(mcpUrl(`oauth/connections/${encodeURIComponent(grantId)}/revoke`), {
    method: "POST",
    headers: bearer(token),
  });
}

export type McpPendingGrant = {
  delegationId: string;
  wallet: string;
  signerId: string;
  policyId: string;
  perTradeUsd: string;
  dailyUsd: string;
  maxSlippageBps: number;
  allowSell: boolean;
  expiresAt: string | null;
};

export type McpDelegation = TradingPermission & {
  maxDurationHours?: number;
  untilRevoked?: boolean;
  spendLimits?: GrantSpendLimits;
  sellAvailable?: boolean;
  pendingGrant?: McpPendingGrant;
  delegationId?: string;
  perTradeUsd?: string;
  dailyUsd?: string;
  usedTodayUsd?: string;
  maxSlippageBps?: number;
  sides?: string[];
  expiresAt?: string | null;
};

export function getMcpDelegation(token: string, signal?: AbortSignal) {
  return requestUrl<McpDelegation>(mcpUrl("mcp/delegation"), { headers: bearer(token), cache: "no-store", signal });
}

export type McpDelegationAction = "prepare" | "activate" | "revoke" | "authorization";

/** Grant changes are owner-signed money permissions: sent once, never retried. */
export function postMcpDelegation<T>(token: string, action: McpDelegationAction, body: Record<string, unknown>) {
  return requestUrl<T>(mcpUrl(`mcp/delegation/${action}`), { method: "POST", headers: bearer(token), body });
}

/** A trade an agent prepared for review in the browser. */
export type AgentTradeIntent = {
  id: string;
  assetId: string;
  ticker: string;
  side: "buy" | "sell";
  stockMint?: string;
  amountUsd?: number;
  amountShares?: number;
  slippageBps: number;
  wallet: string;
  expiresAt: string;
};

export function getAgentTradeIntent(token: string, intentId: string, signal?: AbortSignal) {
  return requestUrl<AgentTradeIntent>(mcpUrl(`mcp/intents/${encodeURIComponent(intentId)}`), {
    headers: bearer(token),
    cache: "no-store",
    signal,
  });
}

/** Binds a reviewed approval to the agent's request before the user signs. */
export function approveAgentTradeIntent(token: string, intentId: string, approvalId: string) {
  return requestUrl<unknown>(
    mcpUrl(`mcp/intents/${encodeURIComponent(intentId)}/approval/${encodeURIComponent(approvalId)}`),
    { method: "POST", headers: bearer(token) },
  );
}

export type OAuthInteraction = {
  clientId: string;
  scope: string;
  resource: string;
  clientKind?: string;
  callbackUrl: string;
  callbackDestination: string;
  requiresNativeConsent: boolean;
};

/** The consent cookie set by the API identifies the interaction, so credentials are included. */
export function getOAuthInteraction(uid: string, signal?: AbortSignal) {
  return requestUrl<OAuthInteraction>(mcpUrl(`oauth/interaction/${encodeURIComponent(uid)}`), {
    credentials: "include",
    signal,
  });
}

/** Approves or refuses a pending OAuth connection; the decision travels in `headers`. */
export function submitOAuthInteraction(uid: string, headers: Record<string, string>) {
  return requestUrl<{ redirect?: string }>(mcpUrl(`oauth/interaction/${encodeURIComponent(uid)}`), {
    method: "POST",
    credentials: "include",
    headers,
  });
}

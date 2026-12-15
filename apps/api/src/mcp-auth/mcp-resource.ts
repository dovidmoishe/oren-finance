import { Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/server';
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node';
import { TRADE_CONNECTION_TTL_MS } from './grant-duration';
import { MCP_TOOLS } from './tools';
import type {
  McpConnection,
  McpResourceDeps,
  McpTool,
  McpToolContext,
} from './tools/mcp-tool';

export type { McpResourceDeps } from './tools/mcp-tool';

const logger = new Logger('McpResource');

const MCP_SCOPES = [
  'oren.read',
  'oren.trade.prepare',
  'oren.trade.execute',
  'oren.agent',
];

/** Opaque OAuth access tokens are checked against current grant and wallet state. */
export async function requireMcpAccess(
  req: Pick<Request, 'headers'>,
  deps: Pick<McpResourceDeps, 'oauth' | 'connections' | 'auth' | 'growth'>,
): Promise<McpConnection | undefined> {
  const match = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '');
  if (!match) return undefined;
  const token = await deps.oauth.provider.AccessToken.find(match[1]);
  if (
    !token?.isValid ||
    token.aud !== deps.oauth.resource ||
    ![...token.scopes].some((scope) => MCP_SCOPES.includes(scope)) ||
    !token.accountId ||
    !token.clientId ||
    !token.grantId
  )
    return undefined;
  const connection = await deps.connections.findForToken({
    grantId: token.grantId,
    clientId: token.clientId,
    userId: token.accountId,
  });
  if (!connection) return undefined;
  if (connection.createdAt.getTime() <= Date.now() - TRADE_CONNECTION_TTL_MS) {
    void deps.growth?.recordOauth({
      eventType: 'oauth_expired',
      accountId: connection.userId,
      sourceId: `expired:${connection.grantId}`,
    });
    return undefined;
  }
  const granted = new Set(connection.scopes.split(/\s+/));
  if (
    [...token.scopes].some(
      (scope) => scope.startsWith('oren.') && !granted.has(scope),
    )
  )
    return undefined;
  await deps.auth.verifyMcpWallet(
    connection.userId,
    connection.walletId,
    connection.wallet,
  );
  return { ...connection, tokenScopes: token.scopes };
}

/** Registers the tools this connection's scopes offer, in list order. */
export function registerMcpTools(
  server: McpServer,
  deps: McpResourceDeps,
  context: McpToolContext,
  tools: readonly McpTool[] = MCP_TOOLS,
): void {
  for (const tool of tools)
    if (tool.available(context, deps)) tool.register(server, deps, context);
}

/** Stateless streamable-HTTP MCP: one server per request, closed afterwards. */
export async function handleMcpRequest(
  req: Request,
  res: Response,
  deps: McpResourceDeps,
) {
  if (req.method !== 'POST') return res.sendStatus(405);
  if (req.headers.origin && req.headers.origin !== deps.oauth.appOrigin)
    return res.sendStatus(403);
  let connection: McpConnection | undefined;
  try {
    connection = await requireMcpAccess(req, deps);
  } catch (error) {
    // Access could not be checked (not denied): report unavailable, not 401.
    logger.warn({
      msg: 'MCP access check failed',
      error: error instanceof Error ? error.name : 'Error',
    });
    return res.sendStatus(503);
  }
  if (!connection) {
    res.setHeader(
      'WWW-Authenticate',
      `Bearer resource_metadata="${deps.oauth.issuer.replace(/\/oauth$/, '')}/.well-known/oauth-protected-resource/mcp"`,
    );
    return res.sendStatus(401);
  }
  res.setHeader('Cache-Control', 'no-store');
  const server = new McpServer({ name: 'oren', version: '0.1.0' });
  registerMcpTools(server, deps, { connection, requestId: randomUUID() });
  const transport = new NodeStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } finally {
    await server.close();
  }
}

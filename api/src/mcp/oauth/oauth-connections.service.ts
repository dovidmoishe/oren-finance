import { Inject, Injectable, Logger } from '@nestjs/common';
import { GrowthRecorder } from '../../admin/reporting/growth-recorder.service';
import { PrivyWalletAuth } from '../../auth/privy-wallet-auth';
import { TRADE_CONNECTION_TTL_MS } from '../../mcp-auth/grant-duration';
import { mcpClientKind } from '../../mcp-auth/oauth-runtime';
import {
  errorName,
  json,
  NO_STORE,
  status,
  type RouteReply,
} from '../http/reply';
import { requireOAuth } from '../mcp-oauth-enabled.guard';
import { MCP_OAUTH_RUNTIME, type McpOAuth } from '../mcp-oauth.provider';
import { McpConnectionRepository } from '../repositories/mcp-connection.repository';

/** The settings page's list of connected agents, and revoking one. */
@Injectable()
export class OAuthConnectionsService {
  private readonly logger = new Logger(OAuthConnectionsService.name);

  constructor(
    @Inject(MCP_OAUTH_RUNTIME) private readonly oauthRuntime: McpOAuth,
    private readonly identity: PrivyWalletAuth,
    private readonly connections: McpConnectionRepository,
    private readonly growth: GrowthRecorder,
  ) {}

  private get oauth() {
    return requireOAuth(this.oauthRuntime);
  }

  async list(authorization: string | undefined): Promise<RouteReply> {
    try {
      const userId = await this.identity.requireMcpUser(authorization);
      const rows = await this.connections.listActiveForUser(userId);
      const connections = await Promise.all(
        rows.map(async (row) => {
          // Registered callbacks identify a client family for display only.
          // Native callbacks do not attest the app or authorize a trade.
          // Missing metadata must not prevent viewing or revoking a grant.
          const client = await this.oauth.provider.Client.find(
            row.clientId,
          ).catch((error: unknown) => {
            this.logger.warn({
              msg: 'OAuth client metadata unavailable',
              clientId: row.clientId,
              error: errorName(error),
            });
            return undefined;
          });
          return {
            ...row,
            tradeConsentExpiresAt: new Date(
              row.createdAt.getTime() + TRADE_CONNECTION_TTL_MS,
            ).toISOString(),
            clientKind: mcpClientKind(client?.redirectUris) ?? null,
            nativeClient:
              client?.redirectUris?.some((uri) => !uri.startsWith('https:')) ??
              false,
          };
        }),
      );
      return json(connections, { headers: NO_STORE });
    } catch (error) {
      // Documented fallback, unchanged from before the move: sign-in and
      // lookup failures both answer 401.
      this.logger.debug({
        msg: 'OAuth connections unavailable',
        error: errorName(error),
      });
      return status(401);
    }
  }

  async revoke(
    grantId: string,
    authorization: string | undefined,
  ): Promise<RouteReply> {
    try {
      const userId = await this.identity.requireMcpUser(authorization);
      const row = await this.connections.revoke(grantId, userId);
      if (!row) return status(404);
      void this.growth.recordOauth({
        eventType: 'oauth_revoked',
        accountId: userId,
        sourceId: `revoked:${row.grantId}`,
      });
      const { provider } = this.oauth;
      await Promise.all([
        provider.AccessToken.revokeByGrantId(row.grantId),
        provider.RefreshToken.revokeByGrantId(row.grantId),
        provider.Grant.find(row.grantId).then((grant) => grant?.destroy()),
      ]);
      return status(204);
    } catch (error) {
      // Documented fallback, unchanged from before the move.
      this.logger.warn({
        msg: 'OAuth connection revoke failed',
        grantId,
        error: errorName(error),
      });
      return status(503);
    }
  }
}

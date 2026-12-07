import { Injectable, Logger } from '@nestjs/common';
import { PrivyWalletAuth } from '../../auth/privy-wallet-auth';
import { approvalMatchesMcpIntent } from '../../mcp-auth/intent-approval';
import {
  errorName,
  json,
  NO_STORE,
  status,
  type RouteReply,
} from '../http/reply';
import {
  McpConnectionRepository,
  type McpOwner,
} from '../repositories/mcp-connection.repository';
import { McpIntentRepository } from '../repositories/mcp-intent.repository';

const INTENT_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** The browser review page's view of an MCP intent, and binding its approval. */
@Injectable()
export class McpIntentService {
  private readonly logger = new Logger(McpIntentService.name);

  constructor(
    private readonly identity: PrivyWalletAuth,
    private readonly intents: McpIntentRepository,
    private readonly connections: McpConnectionRepository,
  ) {}

  async reviewDetails(
    id: string,
    authorization: string | undefined,
  ): Promise<RouteReply> {
    if (!INTENT_ID.test(id)) return status(404);
    try {
      const owner = await this.identity.requireMcpIdentity(authorization);
      const intent = await this.intents.findBrowserIntent(id, owner);
      if (!intent) return status(404);
      if (!(await this.connections.isActive(intent.grantId, owner)))
        return status(404);
      return json(
        {
          id: intent.id,
          assetId: intent.assetId,
          ticker: intent.ticker,
          // Display values for the review page; the signed amounts are raw.
          amountUsd:
            intent.amountUsd == null ? undefined : Number(intent.amountUsd),
          amountShares:
            intent.amountShares == null
              ? undefined
              : Number(intent.amountShares),
          side: intent.side,
          stockMint: intent.stockMint,
          slippageBps: intent.slippageBps,
          wallet: intent.wallet,
          expiresAt: intent.expiresAt,
        },
        { headers: NO_STORE },
      );
    } catch (error) {
      // Documented fallback, unchanged from before the move: sign-in and
      // lookup failures both answer 401 so the page asks to sign in again.
      this.logger.debug({
        msg: 'Intent review unavailable',
        intentId: id,
        error: errorName(error),
      });
      return status(401);
    }
  }

  /**
   * Binds the browser approval the user is about to sign to the intent, once.
   * The approval must be this owner's prepared swap for exactly these terms.
   */
  async bindApproval(
    id: string,
    approvalId: string,
    authorization: string | undefined,
  ): Promise<RouteReply> {
    try {
      const owner = await this.identity.requireMcpIdentity(authorization);
      return await this.claim(id, approvalId, owner);
    } catch (error) {
      // Documented fallback, unchanged from before the move.
      this.logger.warn({
        msg: 'Intent approval refused',
        intentId: id,
        error: errorName(error),
      });
      return status(400);
    }
  }

  private async claim(
    id: string,
    approvalId: string,
    owner: McpOwner,
  ): Promise<RouteReply> {
    const intent = await this.intents.findBrowserIntent(id, owner);
    if (!intent) return status(404);
    if (
      !(await this.connections.isActive(intent.grantId, owner, intent.clientId))
    )
      return status(404);
    const approval = await this.intents.findSwapApproval(approvalId, owner);
    if (
      !approval ||
      approval.status !== 'prepared' ||
      approval.expiresAt <= new Date() ||
      !approvalMatchesMcpIntent(
        intent,
        // Approval details are JSON written by the execution module.
        approval.details.quote as Record<string, unknown> | undefined,
        approval.details.expectation as Record<string, unknown> | undefined,
        approval.referenceId,
      )
    )
      return status(403);
    if (!(await this.intents.claimForApproval(intent.id, approvalId))) {
      // Lost the race: fine if the same approval was bound already.
      const bound = await this.intents.approvalIdOf(intent.id);
      if (bound !== approvalId) return status(409);
    }
    return status(204);
  }
}

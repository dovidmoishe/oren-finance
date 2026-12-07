import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { DRIZZLE } from '../../config/constants';
import type { Database } from '../../database/database.provider';
import {
  mcpDelegatedExecutions,
  mcpTradeIntents,
  tradeApprovals,
} from '../../database/schema';
import { transition } from '../../common/state/transition';
import { tradeIntentStates } from '../../mcp-auth/trade-states';
import type { McpOwner } from './mcp-connection.repository';

export type McpIntentRow = typeof mcpTradeIntents.$inferSelect;
export type NewMcpIntent = typeof mcpTradeIntents.$inferInsert;
export type TradeApprovalRow = typeof tradeApprovals.$inferSelect;

/** The OAuth connection an MCP request runs under. */
export interface IntentScope {
  grantId: string;
  clientId: string;
  userId: string;
  wallet: string;
}

function ownedBy(intentId: string, scope: IntentScope) {
  return [
    eq(mcpTradeIntents.id, intentId),
    eq(mcpTradeIntents.grantId, scope.grantId),
    eq(mcpTradeIntents.clientId, scope.clientId),
    eq(mcpTradeIntents.userId, scope.userId),
    eq(mcpTradeIntents.wallet, scope.wallet),
  ];
}

/** Trade intents prepared over MCP, and the approval and execution rows they lead to. */
@Injectable()
export class McpIntentRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async create(
    intent: NewMcpIntent,
  ): Promise<Pick<McpIntentRow, 'id' | 'expiresAt'>> {
    const [created] = await this.db
      .insert(mcpTradeIntents)
      .values(intent)
      .returning({
        id: mcpTradeIntents.id,
        expiresAt: mcpTradeIntents.expiresAt,
      });
    return created;
  }

  async findForConnection(
    intentId: string,
    scope: IntentScope,
  ): Promise<McpIntentRow | undefined> {
    const [intent] = await this.db
      .select()
      .from(mcpTradeIntents)
      .where(and(...ownedBy(intentId, scope)))
      .limit(1);
    return intent;
  }

  /** An unexpired, still-prepared intent of this connection. */
  async findPreparedForConnection(
    intentId: string,
    scope: IntentScope,
  ): Promise<Pick<McpIntentRow, 'id' | 'mode'> | undefined> {
    const [intent] = await this.db
      .select({ id: mcpTradeIntents.id, mode: mcpTradeIntents.mode })
      .from(mcpTradeIntents)
      .where(
        and(
          ...ownedBy(intentId, scope),
          gt(mcpTradeIntents.expiresAt, new Date()),
          eq(mcpTradeIntents.status, 'prepared'),
        ),
      )
      .limit(1);
    return intent;
  }

  async findStatusForConnection(intentId: string, scope: IntentScope) {
    const [intent] = await this.db
      .select({
        id: mcpTradeIntents.id,
        approvalId: mcpTradeIntents.approvalId,
        mode: mcpTradeIntents.mode,
        status: mcpTradeIntents.status,
        slippageBps: mcpTradeIntents.slippageBps,
        expiresAt: mcpTradeIntents.expiresAt,
      })
      .from(mcpTradeIntents)
      .where(and(...ownedBy(intentId, scope)))
      .limit(1);
    return intent;
  }

  /**
   * Hands a still-prepared delegated intent to browser review. Once moved the
   * delegated path can no longer execute it. False when it was not movable.
   */
  async moveToBrowserReview(
    intentId: string,
    options: { onlyUnexpired: boolean },
  ): Promise<boolean> {
    const [converted] = await this.db
      .update(mcpTradeIntents)
      .set({ mode: 'browser', delegationId: null })
      .where(
        and(
          eq(mcpTradeIntents.id, intentId),
          eq(mcpTradeIntents.status, 'prepared'),
          eq(mcpTradeIntents.mode, 'delegated'),
          ...(options.onlyUnexpired
            ? [gt(mcpTradeIntents.expiresAt, new Date())]
            : []),
        ),
      )
      .returning({ id: mcpTradeIntents.id });
    return Boolean(converted);
  }

  async findDelegatedExecution(intentId: string) {
    const [execution] = await this.db
      .select({
        id: mcpDelegatedExecutions.id,
        privyRequest: mcpDelegatedExecutions.privyRequest,
        state: mcpDelegatedExecutions.state,
        chainSignature: mcpDelegatedExecutions.chainSignature,
        errorCode: mcpDelegatedExecutions.errorCode,
      })
      .from(mcpDelegatedExecutions)
      .where(eq(mcpDelegatedExecutions.intentId, intentId))
      .limit(1);
    return execution;
  }

  async findApprovalStatus(
    approvalId: string,
    owner: Pick<McpOwner, 'userId' | 'wallet'>,
  ) {
    const [approval] = await this.db
      .select({
        status: tradeApprovals.status,
        signature: tradeApprovals.signature,
        expiresAt: tradeApprovals.expiresAt,
      })
      .from(tradeApprovals)
      .where(
        and(
          eq(tradeApprovals.id, approvalId),
          eq(tradeApprovals.userId, owner.userId),
          eq(tradeApprovals.wallet, owner.wallet),
        ),
      )
      .limit(1);
    return approval;
  }

  /** An unexpired browser-review intent of the owner, still prepared. */
  async findBrowserIntent(
    intentId: string,
    owner: McpOwner,
  ): Promise<McpIntentRow | undefined> {
    const [intent] = await this.db
      .select()
      .from(mcpTradeIntents)
      .where(
        and(
          eq(mcpTradeIntents.id, intentId),
          eq(mcpTradeIntents.userId, owner.userId),
          eq(mcpTradeIntents.wallet, owner.wallet),
          gt(mcpTradeIntents.expiresAt, new Date()),
          eq(mcpTradeIntents.mode, 'browser'),
          eq(mcpTradeIntents.status, 'prepared'),
        ),
      )
      .limit(1);
    return intent;
  }

  async findSwapApproval(
    approvalId: string,
    owner: McpOwner,
  ): Promise<TradeApprovalRow | undefined> {
    const [approval] = await this.db
      .select()
      .from(tradeApprovals)
      .where(
        and(
          eq(tradeApprovals.id, approvalId),
          eq(tradeApprovals.userId, owner.userId),
          eq(tradeApprovals.wallet, owner.wallet),
          eq(tradeApprovals.walletId, owner.walletId),
          eq(tradeApprovals.kind, 'swap'),
        ),
      )
      .limit(1);
    return approval;
  }

  /**
   * prepared -> executing for a browser intent with no approval yet, binding
   * the approval in the same statement. False when another request won.
   */
  async claimForApproval(
    intentId: string,
    approvalId: string,
  ): Promise<boolean> {
    const claimed = await transition(this.db, {
      table: mcpTradeIntents,
      machine: tradeIntentStates,
      idColumn: mcpTradeIntents.id,
      stateColumn: mcpTradeIntents.status,
      stateKey: 'status',
      id: intentId,
      from: ['prepared'],
      to: 'executing',
      set: { approvalId },
      where: [
        isNull(mcpTradeIntents.approvalId),
        eq(mcpTradeIntents.mode, 'browser'),
      ],
    });
    return claimed !== null;
  }

  async approvalIdOf(intentId: string): Promise<string | null | undefined> {
    const [existing] = await this.db
      .select({ approvalId: mcpTradeIntents.approvalId })
      .from(mcpTradeIntents)
      .where(eq(mcpTradeIntents.id, intentId))
      .limit(1);
    return existing?.approvalId;
  }
}

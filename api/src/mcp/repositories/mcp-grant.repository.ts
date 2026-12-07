import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import { DRIZZLE } from '../../config/constants';
import type { Database } from '../../database/database.provider';
import {
  mcpApiTradeAuthorizations,
  mcpApiTradeGrants,
  mcpBudgetReservations,
  mcpTradeDelegations,
} from '../../database/schema';
import { ApiTradeRepository } from '../../mcp-auth/api-trade.repository';
import type { McpOwner } from './mcp-connection.repository';

export type McpDelegationRow = typeof mcpTradeDelegations.$inferSelect;
export type McpApiTradeGrantRow = typeof mcpApiTradeGrants.$inferSelect;

/**
 * Read side of signing grants: the delegation the signer gate enforces and the
 * API's independent grant record. Writes stay with the money path
 * (`ApiTradeAuthorization` and the signer gate).
 */
@Injectable()
export class McpGrantRepository {
  /** The money path's repository for the API grant table, reused for reads. */
  private readonly apiGrants: ApiTradeRepository;

  constructor(@Inject(DRIZZLE) private readonly db: Database) {
    this.apiGrants = new ApiTradeRepository(db);
  }

  /** The owner's delegation that is waiting for the signer or active. */
  async findLiveDelegation(
    owner: McpOwner,
  ): Promise<McpDelegationRow | undefined> {
    const [delegation] = await this.db
      .select()
      .from(mcpTradeDelegations)
      .where(
        and(
          eq(mcpTradeDelegations.userId, owner.userId),
          eq(mcpTradeDelegations.walletId, owner.walletId),
          eq(mcpTradeDelegations.wallet, owner.wallet),
          inArray(mcpTradeDelegations.status, ['pending_signer', 'active']),
        ),
      )
      .limit(1);
    return delegation;
  }

  /** The newest delegation for the connection's wallet, in any state. */
  async latestDelegation(
    owner: McpOwner,
  ): Promise<McpDelegationRow | undefined> {
    const [delegation] = await this.db
      .select()
      .from(mcpTradeDelegations)
      .where(
        and(
          eq(mcpTradeDelegations.userId, owner.userId),
          eq(mcpTradeDelegations.walletId, owner.walletId),
          eq(mcpTradeDelegations.wallet, owner.wallet),
        ),
      )
      .orderBy(desc(mcpTradeDelegations.createdAt))
      .limit(1);
    return delegation;
  }

  /** The owner's active, unexpired delegation. */
  async findActiveDelegation(
    owner: McpOwner,
  ): Promise<Pick<McpDelegationRow, 'id' | 'policyId'> | undefined> {
    const [delegation] = await this.db
      .select({
        id: mcpTradeDelegations.id,
        policyId: mcpTradeDelegations.policyId,
      })
      .from(mcpTradeDelegations)
      .where(
        and(
          eq(mcpTradeDelegations.userId, owner.userId),
          eq(mcpTradeDelegations.walletId, owner.walletId),
          eq(mcpTradeDelegations.wallet, owner.wallet),
          eq(mcpTradeDelegations.status, 'active'),
          or(
            isNull(mcpTradeDelegations.expiresAt),
            gt(mcpTradeDelegations.expiresAt, new Date()),
          ),
        ),
      )
      .limit(1);
    return delegation;
  }

  /** The API's own record of the grant with this id, for this owner. */
  findApiGrant(
    id: string,
    owner: McpOwner,
  ): Promise<McpApiTradeGrantRow | undefined> {
    return this.apiGrants.findOwnedGrant(id, owner);
  }

  /** Whether the API grant matching the delegation is active and unexpired. */
  async hasActiveApiGrant(
    delegation: Pick<McpDelegationRow, 'id' | 'policyId'>,
    owner: McpOwner,
  ): Promise<boolean> {
    const [grant] = await this.db
      .select({ id: mcpApiTradeGrants.id })
      .from(mcpApiTradeGrants)
      .where(
        and(
          eq(mcpApiTradeGrants.id, delegation.id),
          eq(mcpApiTradeGrants.policyId, delegation.policyId),
          eq(mcpApiTradeGrants.userId, owner.userId),
          eq(mcpApiTradeGrants.walletId, owner.walletId),
          eq(mcpApiTradeGrants.wallet, owner.wallet),
          eq(mcpApiTradeGrants.status, 'active'),
          or(
            isNull(mcpApiTradeGrants.expiresAt),
            gt(mcpApiTradeGrants.expiresAt, new Date()),
          ),
        ),
      );
    return Boolean(grant);
  }

  /**
   * USD counted against the daily budget since `since`, as decimal strings:
   * the gate's reservations (open ones, plus consumed ones in the window) and
   * the API's authorizations for the same grant.
   */
  async usedSince(
    delegationId: string,
    apiGrantId: string,
    since: Date,
  ): Promise<{ reserved: string; authorized: string }> {
    const [usage] = await this.db
      .select({
        total: sql<string>`COALESCE(SUM(${mcpBudgetReservations.amountUsd}), 0)`,
      })
      .from(mcpBudgetReservations)
      .where(
        and(
          eq(mcpBudgetReservations.delegationId, delegationId),
          or(
            eq(mcpBudgetReservations.status, 'reserved'),
            and(
              eq(mcpBudgetReservations.status, 'consumed'),
              gt(mcpBudgetReservations.createdAt, since),
            ),
          ),
        ),
      );
    const [apiUsage] = await this.db
      .select({
        total: sql<string>`COALESCE(SUM(${mcpApiTradeAuthorizations.amountUsd}), 0)`,
      })
      .from(mcpApiTradeAuthorizations)
      .where(
        and(
          eq(mcpApiTradeAuthorizations.delegationId, apiGrantId),
          gt(mcpApiTradeAuthorizations.createdAt, since),
        ),
      );
    return { reserved: usage.total, authorized: apiUsage.total };
  }
}

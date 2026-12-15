import { and, eq, inArray } from 'drizzle-orm';
import { transition } from '../common/state/transition';
import type { Database } from '../database/database.provider';
import { mcpAuditEvents, mcpTradeDelegations } from '../database/schema';
import { tradeDelegationStates } from '../mcp-auth/trade-states';

type AuditEvent = typeof mcpAuditEvents.$inferInsert;

/** Enrollment queries: a wallet's signer grant and its audit trail. */
export class GateGrantRepository {
  constructor(private readonly db: Database) {}

  async findOpenDelegation(owner: {
    walletId: string;
    userId: string;
    wallet: string;
  }) {
    const [open] = await this.db
      .select()
      .from(mcpTradeDelegations)
      .where(
        and(
          eq(mcpTradeDelegations.walletId, owner.walletId),
          eq(mcpTradeDelegations.userId, owner.userId),
          eq(mcpTradeDelegations.wallet, owner.wallet),
          inArray(mcpTradeDelegations.status, ['pending_signer', 'active']),
        ),
      )
      .limit(1);
    return open;
  }

  expireDelegation(id: string) {
    return transition(this.db, {
      table: mcpTradeDelegations,
      machine: tradeDelegationStates,
      idColumn: mcpTradeDelegations.id,
      stateColumn: mcpTradeDelegations.status,
      stateKey: 'status',
      id,
      to: 'expired',
    });
  }

  insertDelegation(
    values: typeof mcpTradeDelegations.$inferInsert,
    audit: Omit<AuditEvent, 'delegationId'>,
  ) {
    return this.db.transaction(async (tx) => {
      const [saved] = await tx
        .insert(mcpTradeDelegations)
        .values(values)
        .returning();
      await tx
        .insert(mcpAuditEvents)
        .values({ ...audit, delegationId: saved.id });
      return saved;
    });
  }

  async findOwnedDelegation(
    id: string,
    owner: { userId: string; walletId: string; wallet: string },
  ) {
    const [delegation] = await this.db
      .select()
      .from(mcpTradeDelegations)
      .where(
        and(
          eq(mcpTradeDelegations.id, id),
          eq(mcpTradeDelegations.userId, owner.userId),
          eq(mcpTradeDelegations.walletId, owner.walletId),
          eq(mcpTradeDelegations.wallet, owner.wallet),
        ),
      )
      .limit(1);
    return delegation;
  }

  /** pending_signer -> active with its audit event. Null when it moved first. */
  activateDelegation(id: string, audit: AuditEvent) {
    return this.db.transaction(async (tx) => {
      const active = await transition(tx, {
        table: mcpTradeDelegations,
        machine: tradeDelegationStates,
        idColumn: mcpTradeDelegations.id,
        stateColumn: mcpTradeDelegations.status,
        stateKey: 'status',
        id,
        to: 'active',
        set: { activatedAt: new Date() },
      });
      if (!active) return null;
      await tx.insert(mcpAuditEvents).values(audit);
      return active;
    });
  }

  /** Revokes an open grant owned by this wallet. False when none was open. */
  revokeDelegation(
    id: string,
    owner: { userId: string; walletId: string; wallet: string },
    reason: string,
  ) {
    return this.db.transaction(async (tx) => {
      const revoked = await transition(tx, {
        table: mcpTradeDelegations,
        machine: tradeDelegationStates,
        idColumn: mcpTradeDelegations.id,
        stateColumn: mcpTradeDelegations.status,
        stateKey: 'status',
        id,
        to: 'revoked',
        set: { revokedAt: new Date(), revokeReason: reason },
        where: [
          eq(mcpTradeDelegations.userId, owner.userId),
          eq(mcpTradeDelegations.walletId, owner.walletId),
          eq(mcpTradeDelegations.wallet, owner.wallet),
        ],
      });
      if (!revoked) return false;
      await tx.insert(mcpAuditEvents).values({
        userId: owner.userId,
        walletId: owner.walletId,
        delegationId: id,
        eventType: 'delegation_revoked',
        details: {},
      });
      return true;
    });
  }
}

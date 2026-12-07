import { and, eq, gt, isNull, or } from 'drizzle-orm';
import { requireTransition, transition } from '../common/state/transition';
import type { Database } from '../database/database.provider';
import {
  mcpApiTradeAuthorizations,
  mcpApiTradeGrants,
  mcpConnections,
  mcpTradeIntents,
} from '../database/schema';
import { apiTradeGrantStates } from './trade-states';

export type ApiTradeGrant = typeof mcpApiTradeGrants.$inferSelect;
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type Owner = { userId: string; walletId: string; wallet: string };
type Actor = Owner & { grantId: string; clientId: string };

const grantTransition = {
  table: mcpApiTradeGrants,
  machine: apiTradeGrantStates,
  idColumn: mcpApiTradeGrants.id,
  stateColumn: mcpApiTradeGrants.status,
  stateKey: 'status',
} as const;

/** The API's own grants and authorizations. The gate's DB role cannot touch these. */
export class ApiTradeRepository {
  constructor(private readonly db: Database) {}

  async findUnexpiredPendingGrant(owner: Pick<Owner, 'userId' | 'walletId'>) {
    const [pending] = await this.db
      .select()
      .from(mcpApiTradeGrants)
      .where(
        and(
          eq(mcpApiTradeGrants.userId, owner.userId),
          eq(mcpApiTradeGrants.walletId, owner.walletId),
          eq(mcpApiTradeGrants.status, 'pending'),
          or(
            isNull(mcpApiTradeGrants.expiresAt),
            gt(mcpApiTradeGrants.expiresAt, new Date()),
          ),
        ),
      );
    return pending;
  }

  async findOwnedGrant(id: string, owner: Owner) {
    const [grant] = await this.db
      .select()
      .from(mcpApiTradeGrants)
      .where(
        and(
          eq(mcpApiTradeGrants.id, id),
          eq(mcpApiTradeGrants.userId, owner.userId),
          eq(mcpApiTradeGrants.walletId, owner.walletId),
          eq(mcpApiTradeGrants.wallet, owner.wallet),
        ),
      );
    return grant;
  }

  /** Insert once; an existing row is returned unchanged for the caller to compare. */
  async insertPendingGrant(values: typeof mcpApiTradeGrants.$inferInsert) {
    await this.db
      .insert(mcpApiTradeGrants)
      .values(values)
      .onConflictDoNothing();
    const [saved] = await this.db
      .select()
      .from(mcpApiTradeGrants)
      .where(eq(mcpApiTradeGrants.id, values.id));
    return saved;
  }

  /**
   * Lock the owner's grant, let `decide` check it and run the gate call, then
   * move it pending -> active in the same transaction.
   */
  activateGrant<T>(
    id: string,
    owner: Owner,
    decide: (grant: ApiTradeGrant | undefined) => Promise<T>,
  ) {
    return this.db.transaction(async (tx) => {
      const [grant] = await tx
        .select()
        .from(mcpApiTradeGrants)
        .where(
          and(
            eq(mcpApiTradeGrants.id, id),
            eq(mcpApiTradeGrants.userId, owner.userId),
            eq(mcpApiTradeGrants.walletId, owner.walletId),
            eq(mcpApiTradeGrants.wallet, owner.wallet),
          ),
        )
        .for('update');
      const result = await decide(grant);
      // Locked FOR UPDATE above, so pending -> active cannot race.
      await requireTransition(tx, {
        ...grantTransition,
        id,
        to: 'active',
        set: { activatedAt: new Date() },
      });
      return result;
    });
  }

  /** Null when it was already revoked or is not this wallet's grant. */
  revokeGrant(id: string, owner: Owner) {
    return transition(this.db, {
      ...grantTransition,
      id,
      to: 'revoked',
      where: [
        eq(mcpApiTradeGrants.userId, owner.userId),
        eq(mcpApiTradeGrants.walletId, owner.walletId),
        eq(mcpApiTradeGrants.wallet, owner.wallet),
      ],
    });
  }

  async findActorIntent(intentId: string, actor: Actor) {
    const [intent] = await this.db
      .select()
      .from(mcpTradeIntents)
      .where(
        and(
          eq(mcpTradeIntents.id, intentId),
          eq(mcpTradeIntents.grantId, actor.grantId),
          eq(mcpTradeIntents.clientId, actor.clientId),
          eq(mcpTradeIntents.userId, actor.userId),
          eq(mcpTradeIntents.wallet, actor.wallet),
        ),
      );
    return intent;
  }

  /** One transaction holding the grant row lock for the budget check and insert. */
  withLockedGrant<T>(
    grantId: string,
    connectionGrantId: string,
    intentId: string,
    work: (
      tx: Tx,
      locked: {
        grant: ApiTradeGrant | undefined;
        connection: typeof mcpConnections.$inferSelect | undefined;
        existing: typeof mcpApiTradeAuthorizations.$inferSelect | undefined;
      },
    ) => Promise<T>,
  ) {
    return this.db.transaction(async (tx) => {
      const [grant] = await tx
        .select()
        .from(mcpApiTradeGrants)
        .where(eq(mcpApiTradeGrants.id, grantId))
        .for('update');
      const [connection] = await tx
        .select()
        .from(mcpConnections)
        .where(eq(mcpConnections.grantId, connectionGrantId));
      const [existing] = await tx
        .select()
        .from(mcpApiTradeAuthorizations)
        .where(eq(mcpApiTradeAuthorizations.intentId, intentId));
      return work(tx, { grant, connection, existing });
    });
  }

  async insertAuthorization(
    tx: Tx,
    values: typeof mcpApiTradeAuthorizations.$inferInsert,
  ) {
    await tx.insert(mcpApiTradeAuthorizations).values(values);
  }
}

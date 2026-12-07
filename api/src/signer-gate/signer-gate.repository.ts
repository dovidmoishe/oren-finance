import { and, eq, inArray, isNull, lt, sql, type SQL } from 'drizzle-orm';
import { transition } from '../common/state/transition';
import type { Database } from '../database/database.provider';
import {
  mcpBudgetReservations,
  mcpConnections,
  mcpDelegatedExecutions,
  mcpTradeDelegations,
  mcpTradeIntents,
  signingControls,
} from '../database/schema';
import { settleTradeBudget } from '../mcp-auth/trade-budget';
import {
  budgetReservationStates,
  delegatedExecutionStates,
  tradeIntentStates,
  type DelegatedExecutionState,
} from '../mcp-auth/trade-states';

export type Delegation = typeof mcpTradeDelegations.$inferSelect;
export type Execution = typeof mcpDelegatedExecutions.$inferSelect;
export type Intent = typeof mcpTradeIntents.$inferSelect;
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type Executor = Database | Tx;

function moveExecution(
  db: Executor,
  id: string,
  to: DelegatedExecutionState,
  options: {
    from?: readonly DelegatedExecutionState[];
    set?: Partial<typeof mcpDelegatedExecutions.$inferInsert>;
    where?: (SQL | undefined)[];
  } = {},
) {
  return transition(db, {
    table: mcpDelegatedExecutions,
    machine: delegatedExecutionStates,
    idColumn: mcpDelegatedExecutions.id,
    stateColumn: mcpDelegatedExecutions.state,
    stateKey: 'state',
    id,
    to,
    from: options.from,
    set: { updatedAt: new Date(), ...options.set },
    where: options.where,
  });
}

function moveIntent(
  db: Executor,
  id: string,
  to: 'submitted' | 'failed',
  executionError?: string,
) {
  return transition(db, {
    table: mcpTradeIntents,
    machine: tradeIntentStates,
    idColumn: mcpTradeIntents.id,
    stateColumn: mcpTradeIntents.status,
    stateKey: 'status',
    id,
    to,
    ...(executionError ? { set: { executionError } } : {}),
  });
}

/** Release an open reservation and fail its intent. Never touches consumed budget. */
async function releaseBudget(tx: Executor, intentId: string, reason: string) {
  const [reservation] = await tx
    .select({ id: mcpBudgetReservations.id })
    .from(mcpBudgetReservations)
    .where(eq(mcpBudgetReservations.intentId, intentId))
    .limit(1);
  if (reservation)
    await transition(tx, {
      table: mcpBudgetReservations,
      machine: budgetReservationStates,
      idColumn: mcpBudgetReservations.id,
      stateColumn: mcpBudgetReservations.status,
      stateKey: 'status',
      id: reservation.id,
      to: 'released',
      set: { settledAt: new Date() },
    });
  await moveIntent(tx, intentId, 'failed', reason);
}

/** Every signer-gate query. Services never import the schema. */
export class SignerGateRepository {
  constructor(private readonly db: Database) {}

  // Kill switch ---------------------------------------------------------

  /** Fails closed: a missing control row counts as halted. */
  async signingHalted(): Promise<boolean> {
    const [row] = await this.db
      .select({ halted: signingControls.delegatedSigningHalted })
      .from(signingControls)
      .where(eq(signingControls.id, 1))
      .limit(1);
    return !row || row.halted === true;
  }

  // Intent ownership ------------------------------------------------------

  async findIntent(id: string) {
    const [intent] = await this.db
      .select()
      .from(mcpTradeIntents)
      .where(eq(mcpTradeIntents.id, id))
      .limit(1);
    return intent;
  }

  async findIntentDelegation(intent: Intent) {
    if (!intent.delegationId) return undefined;
    const [delegation] = await this.db
      .select()
      .from(mcpTradeDelegations)
      .where(
        and(
          eq(mcpTradeDelegations.id, intent.delegationId),
          eq(mcpTradeDelegations.userId, intent.userId),
          eq(mcpTradeDelegations.wallet, intent.wallet),
        ),
      )
      .limit(1);
    return delegation;
  }

  async findExecuteConnection(intent: Intent, walletId: string) {
    const [connection] = await this.db
      .select()
      .from(mcpConnections)
      .where(
        and(
          eq(mcpConnections.grantId, intent.grantId),
          eq(mcpConnections.clientId, intent.clientId),
          eq(mcpConnections.userId, intent.userId),
          eq(mcpConnections.walletId, walletId),
          eq(mcpConnections.wallet, intent.wallet),
          isNull(mcpConnections.revokedAt),
        ),
      )
      .limit(1);
    return connection;
  }

  async findReservation(intentId: string) {
    const [reservation] = await this.db
      .select()
      .from(mcpBudgetReservations)
      .where(eq(mcpBudgetReservations.intentId, intentId))
      .limit(1);
    return reservation;
  }

  // Executions ------------------------------------------------------------

  async findExecution(id: string) {
    const [execution] = await this.db
      .select()
      .from(mcpDelegatedExecutions)
      .where(eq(mcpDelegatedExecutions.id, id))
      .limit(1);
    return execution;
  }

  async findExecutionForIntent(intentId: string) {
    const [execution] = await this.db
      .select()
      .from(mcpDelegatedExecutions)
      .where(eq(mcpDelegatedExecutions.intentId, intentId))
      .limit(1);
    return execution;
  }

  /** Swap one unsigned challenge for a requote. Not a state move. */
  async replaceChallenge(
    id: string,
    values: Pick<
      typeof mcpDelegatedExecutions.$inferInsert,
      | 'unsignedTransaction'
      | 'privyRequest'
      | 'requestExpiresAt'
      | 'lastValidBlockHeight'
      | 'errorCode'
    >,
  ) {
    const [updated] = await this.db
      .update(mcpDelegatedExecutions)
      .set({ ...values, updatedAt: new Date() })
      .where(
        and(
          eq(mcpDelegatedExecutions.id, id),
          eq(mcpDelegatedExecutions.state, 'challenged'),
          isNull(mcpDelegatedExecutions.signedTransaction),
          isNull(mcpDelegatedExecutions.chainSignature),
          isNull(mcpDelegatedExecutions.errorCode),
        ),
      )
      .returning();
    return updated;
  }

  /**
   * challenged -> signing, only while the delegation is still active,
   * unexpired and unrevoked, its intent is still executing, and signing is
   * not halted. One statement, so a revoke or halt committed before the claim
   * always wins. Null when any guard failed or another caller claimed first.
   */
  claimForSigning(id: string, delegationId: string) {
    const d = mcpTradeDelegations;
    const i = mcpTradeIntents;
    return moveExecution(this.db, id, 'signing', {
      from: ['challenged'],
      where: [
        sql`EXISTS (SELECT 1 FROM ${i} JOIN ${d} ON ${d.id} = ${i.delegationId}
          WHERE ${i.id} = ${mcpDelegatedExecutions.intentId}
            AND ${i.status} = 'executing'
            AND ${d.id} = ${delegationId}
            AND ${d.status} = 'active'
            AND ${d.revokedAt} IS NULL
            AND (${d.expiresAt} IS NULL OR ${d.expiresAt} > now()))`,
        sql`EXISTS (SELECT 1 FROM ${signingControls}
          WHERE ${signingControls.id} = 1
            AND ${signingControls.delegatedSigningHalted} = false)`,
      ],
    });
  }

  markSigned(id: string, signedTransaction: string, chainSignature: string) {
    return moveExecution(this.db, id, 'signed', {
      from: ['signing'],
      set: { signedTransaction, chainSignature },
    });
  }

  markPending(
    id: string,
    from: readonly DelegatedExecutionState[],
    errorCode: string,
    chainSignature?: string,
  ) {
    return moveExecution(this.db, id, 'pending', {
      from,
      set: { errorCode, ...(chainSignature ? { chainSignature } : {}) },
    });
  }

  /** Sent or found on chain. Never moves a confirmed or failed row back. */
  async markBroadcast(
    id: string,
    intentId: string,
    from: readonly DelegatedExecutionState[],
    chainSignature?: string,
    /** Bytes a sponsored send returned, kept with the move when present. */
    signedTransaction?: string,
  ) {
    const moved = await moveExecution(this.db, id, 'broadcast', {
      from,
      set: {
        ...(chainSignature ? { chainSignature } : {}),
        ...(signedTransaction ? { signedTransaction } : {}),
      },
    });
    // The intent may already be submitted by an earlier broadcast.
    if (moved) await moveIntent(this.db, intentId, 'submitted');
    return moved;
  }

  /**
   * Fail an execution that never reached the chain, release its reservation
   * and fail its intent, in one transaction. False when the row moved first.
   */
  failUnsent(
    id: string,
    from: readonly DelegatedExecutionState[],
    errorCode: string,
  ) {
    return this.db.transaction(async (tx) => {
      const failed = await moveExecution(tx, id, 'failed', {
        from,
        set: { errorCode },
        where: [
          isNull(mcpDelegatedExecutions.signedTransaction),
          isNull(mcpDelegatedExecutions.chainSignature),
        ],
      });
      if (!failed) return false;
      await releaseBudget(tx, failed.intentId, errorCode);
      return true;
    });
  }

  /** Landed: settle the budget with the execution's move. Null if it moved first. */
  settleLanded(
    execution: Execution,
    outcome: 'confirmed' | 'definite_failure',
    errorCode = 'chain_failure',
  ) {
    return this.db.transaction(async (tx) => {
      const moved = await moveExecution(
        tx,
        execution.id,
        outcome === 'confirmed' ? 'confirmed' : 'failed',
        {
          from: ['signed', 'pending', 'broadcast'],
          ...(outcome === 'definite_failure' ? { set: { errorCode } } : {}),
        },
      );
      if (!moved) return null;
      await settleTradeBudget(
        tx,
        execution.intentId,
        outcome,
        ...(outcome === 'definite_failure' ? [errorCode] : []),
      );
      return moved;
    });
  }

  /**
   * Non-final executions last touched before `before`. Random order, so rows
   * that legitimately stay pending (an unresolved sponsored send) cannot
   * starve the rest of a sweep.
   */
  listWaiting(before: Date, limit: number) {
    return this.db
      .select({ id: mcpDelegatedExecutions.id })
      .from(mcpDelegatedExecutions)
      .where(
        and(
          inArray(mcpDelegatedExecutions.state, [
            'challenged',
            'signing',
            'pending',
            'signed',
            'broadcast',
          ]),
          lt(mcpDelegatedExecutions.updatedAt, before),
        ),
      )
      .orderBy(sql`random()`)
      .limit(limit);
  }
}

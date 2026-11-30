import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { transition } from '../common/state/transition';
import { executionStates } from './execution-states';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { executionJobs, executions } from '../database/schema';
import type { PlatformFee } from '../../types/quote';
import type {
  ExecutionFeature,
  ExecutionStatus,
  ExecutionType,
} from '../../types/execution';

export type ExecutionRow = typeof executions.$inferSelect;

export interface InsertExecutionInput {
  /** The signed-in account that prepared the trade; weekly rewards attribute fills by it. */
  rewardUserId?: string;
  walletAddress: string;
  type: ExecutionType;
  assetId?: string;
  ticker?: string;
  tokenMint?: string;
  inputAsset?: string;
  outputAsset?: string;
  amount?: number;
  amountUsd?: number;
  provider?: string;
  platformFee?: PlatformFee | null;
  featureSource?: ExecutionFeature;
  status: ExecutionStatus;
  transactionSignature?: string;
  /** Quote id and exact unsigned transaction, so confirm survives a restart. */
  quoteId?: string;
  preparedTransaction?: string;
}

@Injectable()
export class ExecutionRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async insert(input: InsertExecutionInput): Promise<ExecutionRow> {
    const [row] = await this.db
      .insert(executions)
      .values({
        rewardUserId: input.rewardUserId,
        walletAddress: input.walletAddress,
        type: input.type,
        assetId: input.assetId,
        ticker: input.ticker,
        tokenMint: input.tokenMint,
        inputAsset: input.inputAsset,
        outputAsset: input.outputAsset,
        amount: input.amount !== undefined ? String(input.amount) : undefined,
        amountUsd:
          input.amountUsd !== undefined ? String(input.amountUsd) : undefined,
        provider: input.provider,
        platformFeeBps: input.platformFee?.bps,
        platformFeeAmountRaw: input.platformFee?.amountRaw,
        platformFeeMint: input.platformFee?.mint,
        featureSource: input.featureSource ?? 'direct',
        status: input.status,
        transactionSignature: input.transactionSignature,
        quoteId: input.quoteId,
        preparedTransaction: input.preparedTransaction,
      })
      .returning();
    return row;
  }

  /**
   * awaiting_signature -> submitted and queue the fill check, in one
   * transaction. A submitted execution may be re-confirmed with the same
   * signature (approval retries), never re-pointed at another one. Returns
   * null when the execution is not this wallet's or is already past submit.
   */
  async submitAndEnqueue(input: {
    /** Fills in the reward account when prepare had none; never replaces one. */
    confirmedUserId?: string;
    executionId: string;
    walletAddress: string;
    transactionSignature: string;
  }): Promise<ExecutionRow | null> {
    return this.db.transaction(async (tx) => {
      const row =
        (await transition(tx, {
          table: executions,
          machine: executionStates,
          idColumn: executions.id,
          stateColumn: executions.status,
          stateKey: 'status',
          id: input.executionId,
          to: 'submitted',
          from: ['awaiting_signature'],
          set: {
            ...(input.confirmedUserId
              ? {
                  rewardUserId: sql`coalesce(${executions.rewardUserId}, ${input.confirmedUserId})`,
                }
              : {}),
            transactionSignature: input.transactionSignature,
            submittedAt: new Date(),
          },
          where: [eq(executions.walletAddress, input.walletAddress)],
        })) ??
        (
          await tx
            .select()
            .from(executions)
            .where(
              and(
                eq(executions.id, input.executionId),
                eq(executions.walletAddress, input.walletAddress),
                eq(executions.status, 'submitted'),
                eq(executions.transactionSignature, input.transactionSignature),
              ),
            )
            .limit(1)
        )[0];
      if (!row) return null;

      await tx
        .insert(executionJobs)
        .values({
          kind: 'swap_fill',
          dedupeKey: `swap:${input.transactionSignature}`,
          executionId: row.id,
          transactionSignature: input.transactionSignature,
          status: 'pending',
        })
        .onConflictDoNothing({ target: executionJobs.dedupeKey });
      return row;
    });
  }

  /**
   * Move an execution along `executionStates`. Returns null when the row is
   * not in an allowed source state (already final, or another writer won).
   */
  async transitionStatus(
    id: string,
    to: ExecutionStatus,
    options: {
      from?: readonly ExecutionStatus[];
      transactionSignature?: string;
    } = {},
  ): Promise<ExecutionRow | null> {
    return transition(this.db, {
      table: executions,
      machine: executionStates,
      idColumn: executions.id,
      stateColumn: executions.status,
      stateKey: 'status',
      id,
      to,
      from: options.from,
      set:
        options.transactionSignature !== undefined
          ? { transactionSignature: options.transactionSignature }
          : {},
    });
  }

  /**
   * awaiting_signature -> confirmed for a limit order or cancel whose
   * signature was verified on chain. A repeat with the same signature returns
   * the confirmed row; anything else (another signature, failed) returns null.
   */
  async confirmVerified(
    id: string,
    transactionSignature: string,
  ): Promise<ExecutionRow | null> {
    const moved = await this.transitionStatus(id, 'confirmed', {
      from: ['awaiting_signature'],
      transactionSignature,
    });
    if (moved) return moved;
    const current = await this.findById(id);
    return current?.status === 'confirmed' &&
      current.transactionSignature === transactionSignature
      ? current
      : null;
  }

  /**
   * The prepared, not yet finished swap for this quote and wallet. Confirm
   * uses it when the in-memory quote cache has no entry (restart, or another
   * API instance prepared it).
   */
  async findPreparedByQuote(
    quoteId: string,
    walletAddress: string,
  ): Promise<ExecutionRow | null> {
    const rows = await this.db
      .select()
      .from(executions)
      .where(
        and(
          eq(executions.quoteId, quoteId),
          eq(executions.walletAddress, walletAddress),
          inArray(executions.status, ['awaiting_signature', 'submitted']),
        ),
      )
      .orderBy(desc(executions.createdAt))
      .limit(1);
    return rows[0] ?? null;
  }

  async findById(id: string): Promise<ExecutionRow | null> {
    const rows = await this.db
      .select()
      .from(executions)
      .where(eq(executions.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async findLatestAwaitingSignature(
    walletAddress: string,
  ): Promise<ExecutionRow | null> {
    const rows = await this.db
      .select()
      .from(executions)
      .where(
        and(
          eq(executions.walletAddress, walletAddress),
          eq(executions.status, 'awaiting_signature'),
        ),
      )
      .orderBy(desc(executions.createdAt))
      .limit(1);
    return rows[0] ?? null;
  }

  async findBySignature(signature: string): Promise<ExecutionRow | null> {
    const rows = await this.db
      .select()
      .from(executions)
      .where(eq(executions.transactionSignature, signature))
      .limit(1);
    return rows[0] ?? null;
  }
}

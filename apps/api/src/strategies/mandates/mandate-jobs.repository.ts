import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, lt, max, sql } from 'drizzle-orm';
import { requireTransition, transition } from '../../common/state/transition';
import { DRIZZLE } from '../../config/constants';
import type { Database } from '../../database/database.provider';
import {
  chargedMicros,
  denyAuthority,
  denyJob,
  mandateJobStates,
  utcDayStart,
} from './mandate-rules';
import {
  dbNow,
  lockMandate,
  ownedJob,
  executableTerms,
  type Executor,
} from './mandate-queries';
import { MandateConflictError, MandateDeniedError } from './mandates.errors';
import { strategyMandateJobs, type MandateJobRow } from './mandates.schema';
import type { MandateDenial, MandatePermission } from './mandates.types';

export interface AuthorizeInput {
  ownerId: string;
  mandateId: string;
  version: number;
  permission: MandatePermission;
  idempotencyKey: string;
  estimateMicros: bigint;
  leaseSeconds: number;
}

export interface FinishInput {
  ownerId: string;
  jobId: string;
  outcome: 'done' | 'failed';
  costMicros: bigint;
  lossMicros: bigint;
  failure?: string;
}

/**
 * Job claims under a mandate. Every check that guards a job runs under the
 * mandate's row lock in the same transaction as the write it protects, so two
 * jobs racing for the last slot, or a job racing a revocation, resolve one
 * way only.
 */
@Injectable()
export class MandateJobRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async authorize(input: AuthorizeInput) {
    return this.db.transaction(async (tx) => {
      const mandate = await lockMandate(tx, input.mandateId, input.ownerId);
      const deny = (reason: MandateDenial) =>
        new MandateDeniedError(reason, input.mandateId);
      if (!mandate) throw deny('not_found');

      const [existing] = await tx
        .select({ id: strategyMandateJobs.id })
        .from(strategyMandateJobs)
        .where(
          and(
            eq(strategyMandateJobs.mandateId, input.mandateId),
            eq(strategyMandateJobs.idempotencyKey, input.idempotencyKey),
          ),
        );
      if (existing) throw deny('duplicate');
      const terms = await executableTerms(
        tx,
        input.ownerId,
        input.mandateId,
        input.version,
      );
      const now = await dbNow(tx);
      await this.abandonLapsed(tx, now, input.mandateId);
      const usage = await this.usage(tx, input, now);
      const reason = denyJob({
        now,
        mandate,
        requestedVersion: input.version,
        terms,
        permission: input.permission,
        estimateMicros: input.estimateMicros,
        ...usage,
      });
      if (reason) throw deny(reason);
      if (!terms) throw deny('stale_version');
      const [job] = await tx
        .insert(strategyMandateJobs)
        .values({
          mandateId: input.mandateId,
          mandateVersion: input.version,
          ownerId: input.ownerId,
          permission: input.permission,
          idempotencyKey: input.idempotencyKey,
          reservedMicros: input.estimateMicros,
          startedAt: now,
          leaseUntil: new Date(now.getTime() + input.leaseSeconds * 1000),
        })
        .returning();
      const { strategyVersionId, assets, params } = terms;
      return { ...job, rules: { strategyVersionId, assets, params } };
    });
  }

  /**
   * Re-checks a running job's mandate right before it acts, and extends its
   * lease. If the mandate was revoked, expired or replaced by a new version,
   * or the lease already lapsed, the job is failed and the call throws.
   */
  async checkpoint(
    ownerId: string,
    jobId: string,
    leaseSeconds: number,
  ): Promise<MandateJobRow> {
    // The failed job must commit before the denial is thrown, so the
    // transaction returns the outcome and the throw happens outside it.
    const outcome = await this.db.transaction(
      async (
        tx,
      ): Promise<
        { denied: MandateDeniedError } | { denied: null; job: MandateJobRow }
      > => {
        const { mandateId } = await ownedJob(tx, ownerId, jobId);
        const mandate = await lockMandate(tx, mandateId, ownerId);
        // Re-read under the mandate lock, which every writer of this job holds.
        const job = await ownedJob(tx, ownerId, jobId);
        const terms = await executableTerms(
          tx,
          ownerId,
          mandateId,
          job.mandateVersion,
        );
        const now = await dbNow(tx);
        const lapsed = job.leaseUntil.getTime() <= now.getTime();
        const reason =
          denyAuthority({
            now,
            mandate,
            requestedVersion: job.mandateVersion,
            terms,
          }) ?? (job.status !== 'running' || lapsed ? 'lease_lost' : null);
        if (reason) {
          if (job.status === 'running')
            await this.end(tx, job.id, now, {
              to: lapsed ? 'abandoned' : 'failed',
              failure: reason,
            });
          return { denied: new MandateDeniedError(reason, mandateId) };
        }
        // Extending the lease is not a status change: the job is `running` and locked.
        const [extended] = await tx
          .update(strategyMandateJobs)
          .set({ leaseUntil: new Date(now.getTime() + leaseSeconds * 1000) })
          .where(
            and(
              eq(strategyMandateJobs.id, job.id),
              eq(strategyMandateJobs.status, 'running'),
            ),
          )
          .returning();
        if (!extended)
          return { denied: new MandateDeniedError('lease_lost', mandateId) };
        return { denied: null, job: extended };
      },
    );
    if (outcome.denied) throw outcome.denied;
    return outcome.job;
  }

  /** Records the actual cost and loss and frees the slot. A finished job is not finished twice. */
  async finish(input: FinishInput): Promise<MandateJobRow> {
    return this.db.transaction(async (tx) => {
      const { mandateId } = await ownedJob(tx, input.ownerId, input.jobId);
      await lockMandate(tx, mandateId, input.ownerId);
      const job = await ownedJob(tx, input.ownerId, input.jobId);
      if (job.status !== 'running') return this.settleStopped(tx, job, input);
      const now = await dbNow(tx);
      return this.end(tx, job.id, now, {
        to: input.outcome,
        costMicros: input.costMicros,
        lossMicros: input.lossMicros,
        failure: input.failure ?? null,
      });
    });
  }

  // A checkpoint or reaper can release a slot before the worker reports
  // actuals. Keep the original terminal state, reason and accounting day.
  private async settleStopped(
    tx: Executor,
    job: MandateJobRow,
    input: FinishInput,
  ) {
    if (job.status === 'failed' || job.status === 'abandoned') {
      if (
        job.costMicros === input.costMicros &&
        job.lossMicros === input.lossMicros
      )
        return job;
      const [settled] = await tx
        .update(strategyMandateJobs)
        .set({ costMicros: input.costMicros, lossMicros: input.lossMicros })
        .where(
          and(
            eq(strategyMandateJobs.id, job.id),
            eq(strategyMandateJobs.status, job.status),
            isNull(strategyMandateJobs.costMicros),
          ),
        )
        .returning();
      if (settled) return settled;
    }
    throw new MandateConflictError('That job already ended');
  }

  /**
   * The recovery path for `running`: jobs whose lease lapsed become
   * `abandoned`, keep their reservation as their charge and free their slot.
   * Returns how many it moved.
   */
  async abandonLapsedJobs(limit = 500): Promise<number> {
    const now = await dbNow(this.db);
    const lapsed = await this.db
      .select({
        id: strategyMandateJobs.id,
        mandateId: strategyMandateJobs.mandateId,
        ownerId: strategyMandateJobs.ownerId,
      })
      .from(strategyMandateJobs)
      .where(
        and(
          eq(strategyMandateJobs.status, 'running'),
          lt(strategyMandateJobs.leaseUntil, now),
        ),
      )
      .limit(limit);
    let moved = 0;
    for (const { id, mandateId, ownerId } of lapsed) {
      const abandoned = await this.db.transaction(async (tx) => {
        if (!(await lockMandate(tx, mandateId, ownerId, true))) return null;
        return this.abandon(tx, id, now);
      });
      if (abandoned) moved++;
    }
    return moved;
  }

  private async abandonLapsed(tx: Executor, now: Date, mandateId: string) {
    const lapsed = await tx
      .select({ id: strategyMandateJobs.id })
      .from(strategyMandateJobs)
      .where(
        and(
          eq(strategyMandateJobs.mandateId, mandateId),
          eq(strategyMandateJobs.status, 'running'),
          lt(strategyMandateJobs.leaseUntil, now),
        ),
      );
    for (const { id } of lapsed) await this.abandon(tx, id, now);
  }

  /** Null when the job already ended or its lease was extended meanwhile. */
  private abandon(tx: Executor, jobId: string, now: Date) {
    return transition(tx, {
      table: strategyMandateJobs,
      machine: mandateJobStates,
      idColumn: strategyMandateJobs.id,
      stateColumn: strategyMandateJobs.status,
      stateKey: 'status',
      id: jobId,
      to: 'abandoned',
      set: { finishedAt: now, failure: 'lease_lost' },
      where: [lt(strategyMandateJobs.leaseUntil, now)],
    });
  }

  private async usage(tx: Executor, input: AuthorizeInput, now: Date) {
    const today = await tx
      .select({
        status: strategyMandateJobs.status,
        costMicros: strategyMandateJobs.costMicros,
        reservedMicros: strategyMandateJobs.reservedMicros,
        lossMicros: strategyMandateJobs.lossMicros,
      })
      .from(strategyMandateJobs)
      .where(
        and(
          eq(strategyMandateJobs.mandateId, input.mandateId),
          sql`(${strategyMandateJobs.finishedAt} is null or ${strategyMandateJobs.finishedAt} >= ${utcDayStart(now).toISOString()}::timestamptz)`,
        ),
      );
    const [{ running }] = await tx
      .select({ running: sql<number>`count(*)::int` })
      .from(strategyMandateJobs)
      .where(
        and(
          eq(strategyMandateJobs.mandateId, input.mandateId),
          eq(strategyMandateJobs.status, 'running'),
        ),
      );
    const [{ last }] = await tx
      .select({ last: max(strategyMandateJobs.startedAt) })
      .from(strategyMandateJobs)
      .where(
        and(
          eq(strategyMandateJobs.mandateId, input.mandateId),
          eq(strategyMandateJobs.permission, input.permission),
        ),
      );
    return {
      running,
      inferenceTodayMicros: today.reduce((s, j) => s + chargedMicros(j), 0n),
      lossTodayMicros: today.reduce((s, j) => s + j.lossMicros, 0n),
      lastStartedAt: last ? new Date(last) : null,
    };
  }

  private async end(
    tx: Executor,
    jobId: string,
    now: Date,
    input: {
      to: 'done' | 'failed' | 'abandoned';
      costMicros?: bigint;
      lossMicros?: bigint;
      failure: string | null;
    },
  ): Promise<MandateJobRow> {
    return requireTransition(tx, {
      table: strategyMandateJobs,
      machine: mandateJobStates,
      idColumn: strategyMandateJobs.id,
      stateColumn: strategyMandateJobs.status,
      stateKey: 'status',
      id: jobId,
      to: input.to,
      set: {
        finishedAt: now,
        failure: input.failure,
        ...(input.costMicros === undefined
          ? {}
          : { costMicros: input.costMicros }),
        ...(input.lossMicros === undefined
          ? {}
          : { lossMicros: input.lossMicros }),
      },
    });
  }
}

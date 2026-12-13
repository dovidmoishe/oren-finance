import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, max, sql } from 'drizzle-orm';
import { requireTransition, transition } from '../../common/state/transition';
import { DRIZZLE } from '../../config/constants';
import type { Database } from '../../database/database.provider';
import {
  mandateStates,
  mandateVersionStates,
  utcDayStart,
} from './mandate-rules';
import {
  executableTerms,
  dbNow,
  lockOwned,
  versionRow,
  type Executor,
} from './mandate-queries';
import { MandateConflictError, MandateNotFoundError } from './mandates.errors';
import {
  strategyMandateJobs,
  strategyMandates,
  strategyMandateVersions,
  type MandateRow,
  type MandateVersionRow,
} from './mandates.schema';
import type { MandateTerms } from './mandates.types';

/**
 * A mandate's lifecycle in Postgres: propose, approve, revoke and read. App
 * memory only; a mandate moves no money. Each write locks the mandate row,
 * the same lock `MandateJobRepository` takes, so an approval or revocation
 * and a job claim never interleave.
 */
@Injectable()
export class MandateRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async create(input: {
    ownerId: string;
    name: string;
    terms: MandateTerms;
    proposalExpiresAt: Date;
  }): Promise<{ mandate: MandateRow; version: MandateVersionRow }> {
    return this.db.transaction(async (tx) => {
      const [mandate] = await tx
        .insert(strategyMandates)
        .values({ ownerId: input.ownerId, name: input.name })
        .returning();
      const version = await this.insertVersion(
        tx,
        mandate.id,
        1,
        input.terms,
        input.proposalExpiresAt,
      );
      return { mandate, version };
    });
  }

  /**
   * Proposes the next version. `baseVersion` is the newest version the owner
   * saw; a newer one means they are revising stale terms. Older open
   * proposals are discarded so only the newest can be approved.
   */
  async propose(input: {
    ownerId: string;
    mandateId: string;
    baseVersion: number;
    terms: MandateTerms;
    proposalExpiresAt: Date;
  }): Promise<MandateVersionRow> {
    return this.db.transaction(async (tx) => {
      const mandate = await lockOwned(tx, input.mandateId, input.ownerId);
      if (mandate.status === 'revoked')
        throw new MandateConflictError('This mandate was revoked');
      const latest = await this.latestVersion(tx, mandate.id);
      if (latest !== input.baseVersion)
        throw new MandateConflictError(
          'The mandate changed since you opened it',
        );
      await this.discardProposals(tx, mandate.id);
      return this.insertVersion(
        tx,
        mandate.id,
        latest + 1,
        input.terms,
        input.proposalExpiresAt,
      );
    });
  }

  /**
   * The owner approves one proposed version: it becomes the only version jobs
   * may run under, and the previous approved version is superseded, which
   * makes jobs prepared under it stale.
   */
  async approve(
    ownerId: string,
    mandateId: string,
    version: number,
  ): Promise<MandateRow> {
    return this.db.transaction(async (tx) => {
      const mandate = await lockOwned(tx, mandateId, ownerId);
      if (mandate.status === 'revoked')
        throw new MandateConflictError('This mandate was revoked');
      const [row] = await tx
        .select()
        .from(strategyMandateVersions)
        .where(
          and(
            eq(strategyMandateVersions.mandateId, mandateId),
            eq(strategyMandateVersions.version, version),
          ),
        );
      if (!row) throw new MandateNotFoundError();
      if (row.status !== 'proposed')
        throw new MandateConflictError('That version is not awaiting approval');
      if (!(await executableTerms(tx, ownerId, mandateId, version, 'proposed')))
        throw new MandateConflictError(
          'These rules are no longer available. Propose eligible rules again.',
        );
      const at = await dbNow(tx);
      if (row.proposalExpiresAt.getTime() <= at.getTime())
        throw new MandateConflictError(
          'That proposal lapsed. Propose it again.',
        );
      if (row.expiresAt.getTime() <= at.getTime())
        throw new MandateConflictError('That version has already expired');
      const current =
        mandate.activeVersion === null
          ? null
          : await versionRow(tx, mandateId, mandate.activeVersion);
      if (current?.status === 'approved')
        await requireTransition(tx, {
          table: strategyMandateVersions,
          machine: mandateVersionStates,
          idColumn: strategyMandateVersions.id,
          stateColumn: strategyMandateVersions.status,
          stateKey: 'status',
          id: current.id,
          to: 'superseded',
        });
      await requireTransition(tx, {
        table: strategyMandateVersions,
        machine: mandateVersionStates,
        idColumn: strategyMandateVersions.id,
        stateColumn: strategyMandateVersions.status,
        stateKey: 'status',
        id: row.id,
        to: 'approved',
        set: { approvedAt: at },
      });
      return requireTransition(tx, {
        table: strategyMandates,
        machine: mandateStates,
        idColumn: strategyMandates.id,
        stateColumn: strategyMandates.status,
        stateKey: 'status',
        id: mandateId,
        to: 'active',
        set: {
          activeVersion: version,
          revision: sql`${strategyMandates.revision} + 1`,
          updatedAt: at,
        },
      });
    });
  }

  /** Final. Open proposals are discarded; running jobs fail at their next checkpoint. */
  async revoke(ownerId: string, mandateId: string): Promise<MandateRow> {
    return this.db.transaction(async (tx) => {
      const mandate = await lockOwned(tx, mandateId, ownerId);
      if (mandate.status === 'revoked') return mandate;
      await this.discardProposals(tx, mandateId);
      return requireTransition(tx, {
        table: strategyMandates,
        machine: mandateStates,
        idColumn: strategyMandates.id,
        stateColumn: strategyMandates.status,
        stateKey: 'status',
        id: mandateId,
        to: 'revoked',
        set: {
          revokedAt: sql`clock_timestamp()`,
          updatedAt: sql`clock_timestamp()`,
          revision: sql`${strategyMandates.revision} + 1`,
        },
      });
    });
  }

  async list(ownerId: string): Promise<MandateRow[]> {
    return this.db
      .select()
      .from(strategyMandates)
      .where(eq(strategyMandates.ownerId, ownerId))
      .orderBy(desc(strategyMandates.createdAt))
      .limit(100);
  }

  async get(
    ownerId: string,
    mandateId: string,
  ): Promise<{ mandate: MandateRow; versions: MandateVersionRow[] }> {
    const [mandate] = await this.db
      .select()
      .from(strategyMandates)
      .where(
        and(
          eq(strategyMandates.id, mandateId),
          eq(strategyMandates.ownerId, ownerId),
        ),
      );
    if (!mandate) throw new MandateNotFoundError();
    const versions = await this.db
      .select()
      .from(strategyMandateVersions)
      .where(eq(strategyMandateVersions.mandateId, mandateId))
      .orderBy(desc(strategyMandateVersions.version));
    return { mandate, versions };
  }

  /** The active versions of these mandates, for list views. */
  async activeVersions(
    mandateIds: string[],
  ): Promise<Map<string, MandateVersionRow>> {
    if (!mandateIds.length) return new Map();
    const rows = await this.db
      .select()
      .from(strategyMandateVersions)
      .where(
        and(
          inArray(strategyMandateVersions.mandateId, mandateIds),
          eq(strategyMandateVersions.status, 'approved'),
        ),
      );
    return new Map(rows.map((r) => [r.mandateId, r]));
  }

  /** Today's jobs (UTC) of an owned mandate, newest first. */
  async jobsToday(ownerId: string, mandateId: string) {
    await this.get(ownerId, mandateId);
    const now = await dbNow(this.db);
    // Window aggregates see all matching jobs before LIMIT, in the same snapshot.
    const j = strategyMandateJobs;
    const rows = await this.db
      .select({
        job: j,
        inference: sql<string>`(sum(coalesce(${j.costMicros},${j.reservedMicros})) over ())::text`,
        loss: sql<string>`(sum(${j.lossMicros}) over ())::text`,
        running: sql<number>`(count(*) filter (where ${j.status}='running') over ())::int`,
      })
      .from(strategyMandateJobs)
      .where(
        and(
          eq(strategyMandateJobs.mandateId, mandateId),
          sql`(${strategyMandateJobs.finishedAt} is null or ${strategyMandateJobs.finishedAt} >= ${utcDayStart(now).toISOString()}::timestamptz)`,
        ),
      )
      .orderBy(desc(strategyMandateJobs.startedAt))
      .limit(500);
    return {
      jobs: rows.map((r) => r.job),
      inference: BigInt(rows[0]?.inference ?? 0),
      loss: BigInt(rows[0]?.loss ?? 0),
      running: rows[0]?.running ?? 0,
    };
  }

  /**
   * Checks every rule and records the running job in one transaction under
   * the mandate's row lock. Denials throw `MandateDeniedError`; a reused
   * idempotency key is a `duplicate` and never authorizes a second time.
   */
  private async insertVersion(
    tx: Executor,
    mandateId: string,
    version: number,
    terms: MandateTerms,
    proposalExpiresAt: Date,
  ): Promise<MandateVersionRow> {
    const [row] = await tx
      .insert(strategyMandateVersions)
      .values({ mandateId, version, ...terms, proposalExpiresAt })
      .returning();
    return row;
  }

  private async discardProposals(tx: Executor, mandateId: string) {
    const open = await tx
      .select({ id: strategyMandateVersions.id })
      .from(strategyMandateVersions)
      .where(
        and(
          eq(strategyMandateVersions.mandateId, mandateId),
          eq(strategyMandateVersions.status, 'proposed'),
        ),
      );
    for (const { id } of open)
      await transition(tx, {
        table: strategyMandateVersions,
        machine: mandateVersionStates,
        idColumn: strategyMandateVersions.id,
        stateColumn: strategyMandateVersions.status,
        stateKey: 'status',
        id,
        to: 'discarded',
      });
  }

  private async latestVersion(tx: Executor, mandateId: string) {
    const [{ latest }] = await tx
      .select({ latest: max(strategyMandateVersions.version) })
      .from(strategyMandateVersions)
      .where(eq(strategyMandateVersions.mandateId, mandateId));
    return latest ?? 0;
  }
}

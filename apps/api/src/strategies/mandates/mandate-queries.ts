// Reads shared by the mandate repositories. Every caller passes the
// transaction it holds, so locks and the clock belong to that transaction.
import { strategies, strategyVersions } from '../../database/strategies.schema';
import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '../../database/database.provider';
import { MandateNotFoundError } from './mandates.errors';
import {
  strategyMandateJobs,
  strategyMandates,
  strategyMandateVersions,
  type MandateRow,
} from './mandates.schema';

/** The database or one of its transactions. */
export type Executor =
  Database | Parameters<Parameters<Database['transaction']>[0]>[0];

export async function versionRow(
  tx: Executor,
  mandateId: string,
  version: number,
) {
  const [row] = await tx
    .select()
    .from(strategyMandateVersions)
    .where(
      and(
        eq(strategyMandateVersions.mandateId, mandateId),
        eq(strategyMandateVersions.version, version),
      ),
    );
  return row ?? null;
}

/** `SELECT ... FOR UPDATE` on the owner's mandate; null when it is not theirs. */
export async function lockMandate(
  tx: Executor,
  mandateId: string,
  ownerId: string,
  skipLocked = false,
): Promise<MandateRow | null> {
  const [row] = await tx
    .select()
    .from(strategyMandates)
    .where(
      and(
        eq(strategyMandates.id, mandateId),
        eq(strategyMandates.ownerId, ownerId),
      ),
    )
    .for('update', skipLocked ? { skipLocked: true } : {});
  return row ?? null;
}

export async function lockOwned(
  tx: Executor,
  mandateId: string,
  ownerId: string,
) {
  const row = await lockMandate(tx, mandateId, ownerId);
  if (!row) throw new MandateNotFoundError();
  return row;
}

export async function ownedJob(tx: Executor, ownerId: string, jobId: string) {
  const [job] = await tx
    .select()
    .from(strategyMandateJobs)
    .where(
      and(
        eq(strategyMandateJobs.id, jobId),
        eq(strategyMandateJobs.ownerId, ownerId),
      ),
    );
  if (!job) throw new MandateNotFoundError();
  return job;
}

/**
 * The database's wall clock, read after any lock is held, so every check
 * and timestamp shares one time source (`now()` would be the transaction's
 * start, before a racing job committed).
 */
export async function dbNow(tx: Executor): Promise<Date> {
  const [row] = await tx.execute<{ ms: number }>(
    sql`select (extract(epoch from clock_timestamp()) * 1000)::float8 as ms`,
  );
  return new Date(Math.floor(row.ms));
}

/** Access and gate status may change after approval. Pin the rule rows until the claim commits. */
export async function executableTerms(
  tx: Executor,
  ownerId: string,
  mandateId: string,
  version: number,
  status: 'approved' | 'proposed' = 'approved',
) {
  const terms = await versionRow(tx, mandateId, version);
  if (!terms || terms.status !== status) return null;
  const [row] = await tx
    .select({
      owner: strategies.ownerId,
      visibility: strategies.visibility,
      status: strategyVersions.status,
      report: strategyVersions.gateReport,
      hash: strategyVersions.sha256,
    })
    .from(strategyVersions)
    .innerJoin(strategies, eq(strategies.id, strategyVersions.strategyId))
    .where(eq(strategyVersions.id, terms.strategyVersionId))
    .for('share');
  if (
    !row ||
    (row.owner !== null &&
      row.owner !== ownerId &&
      row.visibility !== 'public') ||
    row.status === 'draft' ||
    row.status === 'retired' ||
    !row.report?.passed ||
    row.report.hash !== row.hash
  )
    return null;
  return terms;
}

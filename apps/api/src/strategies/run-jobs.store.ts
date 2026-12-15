import { randomUUID } from 'node:crypto';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, inArray, lte, or, sql } from 'drizzle-orm';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { strategyRuns } from '../database/schema';
import {
  strategyRunJobs,
  type RunJobOutcome,
  type RunJobStatus,
} from '../database/strategy-jobs.schema';
import { addHold, runStatus } from './holds';
import {
  describeJob,
  JOB_LEASE_MS,
  jobWindow,
  LeaseLostError,
  retryDelay,
  type RunJob,
  type RunLease,
  type StepJob,
} from './run-jobs';
import { bump, insertEvent, type RunRow, type Tx } from './run-writes';

/**
 * How many due jobs past `limit` one claim looks at. A job whose run ended,
 * whose rules changed, that is held or that ran out of attempts is set aside
 * without counting, so this many stale jobs at the head of the queue never
 * hide a claimable one behind them.
 */
const CLAIM_SCAN_EXTRA = 16;

/** Moves a job between states, only from the allowed ones. Null when it was not in one. */
async function transition(
  tx: Tx | Database,
  jobId: string,
  from: RunJobStatus[],
  set: Partial<typeof strategyRunJobs.$inferInsert>,
  token?: string,
) {
  const [row] = await tx
    .update(strategyRunJobs)
    .set({ ...set, updatedAt: sql`now()` })
    .where(
      and(
        eq(strategyRunJobs.id, jobId),
        inArray(strategyRunJobs.status, from),
        token === undefined ? undefined : eq(strategyRunJobs.leaseToken, token),
      ),
    )
    .returning();
  return row ?? null;
}

const released = {
  leaseToken: null,
  leaseOwner: null,
  leaseUntil: null,
} as const;

/**
 * Checks the lease inside a step's write transaction (after the run row is
 * locked) and records how far the step got. With `done`, finishes the job in
 * the same commit as the step's last write, so a redelivered job never finds
 * saved work without a finished job, or the reverse.
 */
export async function fenceJob(tx: Tx, job: StepJob, run: RunRow) {
  if (
    run.mode !== 'paper' ||
    run.endedAt ||
    (job.done !== 'held' &&
      run.holds.some((h) => ['user', 'kill', 'limit'].includes(h.kind)))
  )
    throw new LeaseLostError(job.lease.jobId);
  const [row] = await tx
    .update(strategyRunJobs)
    .set({
      checkpoint: sql`${strategyRunJobs.checkpoint} || ${JSON.stringify(job.checkpoint)}::jsonb`,
      ...(job.done
        ? {
            status: 'done' as const,
            outcome: job.done,
            finishedAt: sql`now()`,
            ...released,
          }
        : {}),
      updatedAt: sql`now()`,
    })
    .where(
      and(
        eq(strategyRunJobs.id, job.lease.jobId),
        eq(strategyRunJobs.runId, run.id),
        eq(strategyRunJobs.versionId, run.versionId),
        eq(strategyRunJobs.paramsRevision, run.paramsRevision),
        eq(strategyRunJobs.status, 'running'),
        eq(strategyRunJobs.leaseToken, job.lease.token),
      ),
    )
    .returning({ id: strategyRunJobs.id });
  if (!row) throw new LeaseLostError(job.lease.jobId);
}

const hhmm = (d: Date) => d.toISOString().slice(11, 16);

@Injectable()
export class StrategyRunJobStore {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /** Release only our own token after a rejected write. Never cancel its replacement. */
  async releaseStale(lease: RunLease, at: Date) {
    return this.db.transaction(async (tx) => {
      const [job] = await tx
        .select()
        .from(strategyRunJobs)
        .where(eq(strategyRunJobs.id, lease.jobId));
      if (!job) return;
      const run = await this.lockRun(tx, job.runId);
      const outcome = obsolete(run, job) ?? 'held';
      await transition(
        tx,
        job.id,
        ['running'],
        superseded(outcome, at),
        lease.token,
      );
    });
  }

  /**
   * Queues one job for each due paper run that has none queued or running
   * and is not paused, killed or stopped at a limit.
   * The job holds the run id, its rule version and the window only. Safe to
   * call from every worker at once: the unique keys make repeats no-ops.
   */
  async enqueueDue(now: Date, limit = 100): Promise<number> {
    const window = jobWindow(now).toISOString();
    const at = now.toISOString();
    const rows = await this.db.execute<{ id: string }>(sql`
      insert into strategy_run_jobs (run_id, version_id, params_revision, window_start, available_at)
      select r.id, r.version_id, r.params_revision, ${window}::timestamptz, ${at}::timestamptz
      from strategy_runs r
      where r.mode = 'paper'
        and r.ended_at is null
        and r.next_at <= ${at}::timestamptz
        -- Paused, killed or stopped at a limit: nothing to step until lifted.
        and not (r.holds @> '[{"kind":"user"}]'::jsonb
          or r.holds @> '[{"kind":"kill"}]'::jsonb
          or r.holds @> '[{"kind":"limit"}]'::jsonb)
        and not exists (
          select 1 from strategy_run_jobs j
          where j.run_id = r.id and j.status in ('queued', 'running')
        )
      order by r.next_at
      limit ${limit}
      on conflict do nothing
      returning id`);
    return rows.length;
  }

  /**
   * Claims up to `limit` jobs that are due, or whose worker's lease ran out,
   * for `owner`. Each claim counts an attempt and gets a fresh token. A job
   * whose run ended, whose rules changed since it was queued, or whose run is
   * held is set aside instead, and the claim moves on to the next one; the
   * next enqueue queues a job for the current rules. A job abandoned on its
   * last attempt fails and pauses its run.
   */
  async claim(
    owner: string,
    now: Date,
    limit = 8,
    leaseMs = JOB_LEASE_MS,
  ): Promise<{ run: RunRow; lease: RunLease; job: RunJob }[]> {
    const exhausted: string[] = [];
    const claimed = await this.db.transaction(async (tx) => {
      const jobs = await tx
        .select()
        .from(strategyRunJobs)
        .where(
          or(
            and(
              eq(strategyRunJobs.status, 'queued'),
              lte(strategyRunJobs.availableAt, now),
            ),
            and(
              eq(strategyRunJobs.status, 'running'),
              lte(strategyRunJobs.leaseUntil, now),
            ),
          ),
        )
        .orderBy(asc(strategyRunJobs.availableAt))
        .limit(limit + CLAIM_SCAN_EXTRA)
        .for('update', { skipLocked: true });
      const out: { run: RunRow; lease: RunLease; job: RunJob }[] = [];
      for (const job of jobs) {
        if (out.length >= limit) break;
        if (job.status === 'running' && job.attempts >= job.maxAttempts) {
          exhausted.push(job.id);
          continue;
        }
        const claim = await this.claimOne(tx, job, owner, now, leaseMs);
        if (claim) out.push(claim);
      }
      return out;
    });
    for (const id of exhausted) await this.failAbandoned(id, now);
    return claimed;
  }

  /** Leases one due job, or sets it aside when its run can no longer take it. */
  private async claimOne(
    tx: Tx,
    job: RunJob,
    owner: string,
    now: Date,
    leaseMs: number,
  ) {
    const [run] = await tx
      .select()
      .from(strategyRuns)
      .where(eq(strategyRuns.id, job.runId));
    const setAside = (outcome: RunJobOutcome) =>
      transition(tx, job.id, ['queued', 'running'], superseded(outcome, now));
    const reason = obsolete(run, job);
    if (reason) return void (await setAside(reason));
    if (run.holds.some((h) => ['user', 'kill', 'limit'].includes(h.kind)))
      return void (await setAside('held'));
    const token = randomUUID();
    const row = await transition(tx, job.id, ['queued', 'running'], {
      status: 'running',
      attempts: job.attempts + 1,
      leaseToken: token,
      leaseOwner: owner,
      leaseUntil: new Date(+now + leaseMs),
      startedAt: now,
      error: job.status === 'running' ? 'LeaseExpired' : job.error,
    });
    return row ? { run, lease: { jobId: job.id, token }, job: row } : undefined;
  }

  /**
   * After a step threw: queue the job again after a backoff, or, on its last
   * attempt, fail it and pause the run so it stops retrying until the user
   * resumes. A no-op (`lost`) when the lease was already taken over.
   */
  async retry(
    lease: RunLease,
    error: string,
    now: Date,
  ): Promise<'retry' | 'failed' | 'lost' | 'superseded'> {
    return this.db.transaction(async (tx) => {
      const [job] = await tx
        .select()
        .from(strategyRunJobs)
        .where(eq(strategyRunJobs.id, lease.jobId));
      if (!job) return 'lost';
      // Run before job, the order every step write locks them in.
      const run = await this.lockRun(tx, job.runId);
      const reason = obsolete(run, job);
      if (reason) {
        const row = await transition(
          tx,
          job.id,
          ['running'],
          superseded(reason, now),
          lease.token,
        );
        return row ? 'superseded' : 'lost';
      }
      if (job.attempts < job.maxAttempts) {
        const row = await transition(
          tx,
          job.id,
          ['running'],
          {
            status: 'queued',
            availableAt: new Date(+now + retryDelay(job.attempts)),
            error,
            ...released,
          },
          lease.token,
        );
        return row ? 'retry' : 'lost';
      }
      const row = await transition(
        tx,
        job.id,
        ['running'],
        failed(error, now),
        lease.token,
      );
      if (!row) return 'lost';
      await this.pauseAfterFailures(tx, run, row, now);
      return 'failed';
    });
  }

  /** Fails a job whose worker vanished on its last attempt, and pauses the run. */
  private async failAbandoned(jobId: string, now: Date) {
    await this.db.transaction(async (tx) => {
      const [job] = await tx
        .select()
        .from(strategyRunJobs)
        .where(eq(strategyRunJobs.id, jobId));
      if (!job) return;
      const run = await this.lockRun(tx, job.runId);
      const reason = obsolete(run, job);
      const change = reason
        ? superseded(reason, now)
        : failed('LeaseExpired', now);
      const [row] = await tx
        .update(strategyRunJobs)
        .set({ ...change, updatedAt: sql`now()` })
        .where(
          and(
            eq(strategyRunJobs.id, jobId),
            eq(strategyRunJobs.status, 'running'),
            lte(strategyRunJobs.leaseUntil, now),
          ),
        )
        .returning();
      if (row?.status === 'failed')
        await this.pauseAfterFailures(tx, run, row, now);
    });
  }

  private async lockRun(tx: Tx, runId: string) {
    const [run] = await tx
      .select()
      .from(strategyRuns)
      .where(eq(strategyRuns.id, runId))
      .for('update');
    return run;
  }

  /** A pause the user lifts with resume: the run keeps what earlier steps saved. */
  private async pauseAfterFailures(
    tx: Tx,
    run: RunRow,
    job: RunJob,
    now: Date,
  ) {
    if (runStatus(run.holds, run.endedAt) === 'ended') return;
    const cause = `the ${hhmm(job.windowStart)} UTC step failed ${job.attempts} times`;
    const next = addHold(run.holds, 'user', cause, now);
    if (!next.changed) return;
    await tx
      .update(strategyRuns)
      .set({ holds: next.holds, ...bump(run) })
      .where(eq(strategyRuns.id, run.id));
    await insertEvent(
      tx,
      run.id,
      'hold',
      { hold: 'user', cause, jobId: job.id, error: job.error },
      `Paused: ${cause}. Nothing trades until you resume; what earlier steps saved is kept. Resume to try again.`,
    );
  }

  /**
   * The owner's view of a run's schedule: its latest job, described. Null
   * before the first job; not found for another owner's run.
   */
  async schedule(runId: string, ownerId: string) {
    const [row] = await this.db
      .select({ ownerId: strategyRuns.ownerId, job: strategyRunJobs })
      .from(strategyRuns)
      .leftJoin(strategyRunJobs, eq(strategyRunJobs.runId, strategyRuns.id))
      .where(eq(strategyRuns.id, runId))
      .orderBy(desc(strategyRunJobs.createdAt))
      .limit(1);
    if (!row || row.ownerId !== ownerId)
      throw new NotFoundException('run not found');
    return row.job ? describeJob(row.job) : null;
  }
}

const failed = (error: string, now: Date) => ({
  status: 'failed' as const,
  outcome: 'retries_exhausted' as const,
  error,
  finishedAt: now,
  ...released,
});

function obsolete(run: RunRow, job: RunJob) {
  if (run.endedAt || run.mode !== 'paper') return 'ended';
  if (
    run.versionId !== job.versionId ||
    run.paramsRevision !== job.paramsRevision
  )
    return 'rules_changed';
  return null;
}
const superseded = (outcome: RunJobOutcome, finishedAt: Date) => ({
  status: 'superseded' as const,
  outcome,
  finishedAt,
  ...released,
});

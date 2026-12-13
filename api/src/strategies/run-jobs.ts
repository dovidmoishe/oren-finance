import type {
  RunJobCheckpoint,
  RunJobOutcome,
  strategyRunJobs,
} from '../database/strategy-jobs.schema';

/**
 * Durable scheduling for paper runs (A4). A due run gets one job per rule
 * version and 15-minute window; a worker claims it with a lease token, and
 * every write the step makes checks the token in the same transaction. A
 * worker that stalls past its lease is replaced, and its late writes fail
 * with `LeaseLostError` instead of saving a second set of fills.
 */

export const JOB_WINDOW_MS = 15 * 60_000;
export const JOB_LEASE_MS = 15 * 60_000;
/** Wait before each retry of a failed step: 5, then 15 minutes. */
const BACKOFF_MS = [5 * 60_000, 15 * 60_000];

export type RunJob = typeof strategyRunJobs.$inferSelect;

/** The claim a step writes under. */
export interface RunLease {
  jobId: string;
  token: string;
}

/** What a fenced write records on its job. */
export interface StepJob {
  lease: RunLease;
  checkpoint: RunJobCheckpoint;
  /** Finishes the job with this outcome, in the same transaction as the write. */
  done?: RunJobOutcome;
}

/** The step's claim was taken over by another worker, or the job already finished. */
export class LeaseLostError extends Error {
  override name = 'LeaseLostError';
  constructor(readonly jobId: string) {
    super(`job ${jobId} is no longer leased to this worker`);
  }
}

/** The start of the 15-minute window `at` falls in. */
export const jobWindow = (at: Date) =>
  new Date(Math.floor(+at / JOB_WINDOW_MS) * JOB_WINDOW_MS);

/** How long to wait before the next attempt, after `attempts` have failed. */
export const retryDelay = (attempts: number) =>
  BACKOFF_MS[Math.min(Math.max(attempts, 1), BACKOFF_MS.length) - 1];

/**
 * A run's schedule as the app shows it: the latest step's state, when a
 * failed step tries again, and which prices were missing. Error is a class
 * name, never a provider message.
 */
export function describeJob(job: RunJob) {
  return {
    jobId: job.id,
    status: job.status,
    outcome: job.outcome,
    windowStart: job.windowStart,
    nextEligibleWindow:
      job.status === 'failed' || job.outcome === 'held'
        ? new Date(+job.windowStart + JOB_WINDOW_MS)
        : null,
    attempts: job.attempts,
    maxAttempts: job.maxAttempts,
    retryAt:
      job.status === 'queued' && job.attempts > 0 ? job.availableAt : null,
    error: job.error,
    missingData: job.checkpoint.missing ?? [],
  };
}

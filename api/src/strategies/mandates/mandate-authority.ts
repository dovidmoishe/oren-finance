import { Injectable, Logger } from '@nestjs/common';
import { MandateDeniedError } from './mandates.errors';
import { MandateJobRepository } from './mandate-jobs.repository';
import type { MandateJobRow } from './mandates.schema';
import type { MandatePermission } from './mandates.types';

/** How long a job may run between checkpoints before its slot is freed. */
export const DEFAULT_LEASE_SECONDS = 300;
const MAX_LEASE_SECONDS = 3600;

export interface AuthorizeJob {
  /** The stored owner of the job (never a value a client or model supplied). */
  ownerId: string;
  mandateId: string;
  /** The approved version the job was prepared under; any other is stale. */
  version: number;
  permission: MandatePermission;
  /** Unique per job; redelivering it is denied as `duplicate`. */
  idempotencyKey: string;
  /** Inference spend held against today's cap until `finish` records the actual. */
  estimateMicros?: bigint;
  leaseSeconds?: number;
}

export interface FinishJob {
  ownerId: string;
  jobId: string;
  outcome: 'done' | 'failed';
  /** Actual inference spend in micro-USD. */
  costMicros: bigint;
  /** Paper loss this job realised, in micro-USD; counts against the daily loss cap. */
  lossMicros?: bigint;
  /** A short failure code, never user data. */
  failure?: string;
}

/**
 * The execution-side API of mandates, for workers that run tests, comparisons
 * and paper cycles:
 *
 * 1. `authorize` before doing anything. It checks ownership, approval, the
 *    pinned version, expiry, permission, concurrency, cadence and the daily
 *    inference and loss caps, and claims a slot in one transaction.
 * 2. `checkpoint` right before each action (and to renew the lease). It
 *    re-checks revocation, expiry and the version, and fails the job if any
 *    changed.
 * 3. `finish` with the actual cost and loss, which frees the slot.
 *
 * Every refusal is a `MandateDeniedError` with a stable reason. Nothing here
 * grants live trading: a mandate has no live mode.
 */
@Injectable()
export class MandateAuthority {
  private readonly logger = new Logger(MandateAuthority.name);

  constructor(private readonly repo: MandateJobRepository) {}

  async authorize(job: AuthorizeJob) {
    const estimateMicros = job.estimateMicros ?? 0n;
    if (estimateMicros < 0n) throw new RangeError('estimate must be >= 0');
    try {
      return await this.repo.authorize({
        ...job,
        estimateMicros,
        leaseSeconds: lease(job.leaseSeconds),
      });
    } catch (e) {
      if (e instanceof MandateDeniedError)
        this.logger.warn({
          msg: 'mandate denied job',
          mandateId: job.mandateId,
          version: job.version,
          permission: job.permission,
          reason: e.reason,
        });
      throw e;
    }
  }

  async checkpoint(
    ownerId: string,
    jobId: string,
    leaseSeconds?: number,
  ): Promise<MandateJobRow> {
    try {
      return await this.repo.checkpoint(ownerId, jobId, lease(leaseSeconds));
    } catch (e) {
      if (e instanceof MandateDeniedError)
        this.logger.warn({
          msg: 'mandate stopped running job',
          mandateId: e.mandateId,
          jobId,
          reason: e.reason,
        });
      throw e;
    }
  }

  finish(job: FinishJob): Promise<MandateJobRow> {
    const lossMicros = job.lossMicros ?? 0n;
    if (job.costMicros < 0n || lossMicros < 0n)
      throw new RangeError('cost and loss must be >= 0');
    return this.repo.finish({ ...job, lossMicros });
  }

  /** Frees slots held by jobs whose lease lapsed. Called by the reaper and safe to call anywhere. */
  abandonLapsedJobs(): Promise<number> {
    return this.repo.abandonLapsedJobs();
  }
}

function lease(seconds: number | undefined): number {
  const s = seconds ?? DEFAULT_LEASE_SECONDS;
  if (!Number.isInteger(s) || s < 1 || s > MAX_LEASE_SECONDS)
    throw new RangeError(`lease must be 1 to ${MAX_LEASE_SECONDS} seconds`);
  return s;
}

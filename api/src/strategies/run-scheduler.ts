import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { Injectable, Logger } from '@nestjs/common';
import { StrategyRunner } from './runner';
import { LeaseLostError, type RunLease } from './run-jobs';
import { StrategyRunJobStore } from './run-jobs.store';
import type { RunRow } from './run-writes';

/** Class name only: messages can carry provider URLs. */
const errorName = (e: unknown) => (e instanceof Error ? e.name : 'NonError');

/**
 * Drives paper runs from the durable job queue: queues a job for each due
 * run, claims one at a time under this worker's name, and steps each one. A step
 * that throws is retried with a backoff, up to its job's attempts; one whose
 * lease was taken over is dropped, since another worker owns it now.
 */
@Injectable()
export class StrategyRunScheduler {
  private readonly log = new Logger(StrategyRunScheduler.name);
  /** Which process holds a lease, for operators; carries no user data. */
  readonly owner = `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;

  constructor(
    private readonly jobs: StrategyRunJobStore,
    private readonly runner: StrategyRunner,
  ) {}

  async tick(at?: Date) {
    const clock = () => at ?? new Date();
    await this.jobs.enqueueDue(clock());
    for (let i = 0; i < 8; i++) {
      const [next] = await this.jobs.claim(this.owner, clock(), 1);
      if (!next) break;
      await this.runOne(next.run, next.lease, clock);
    }
  }

  private async runOne(run: RunRow, lease: RunLease, clock: () => Date) {
    try {
      await this.runner.step(run, clock(), lease);
    } catch (e) {
      if (e instanceof LeaseLostError) {
        await this.jobs.releaseStale(lease, clock());
        this.log.warn({
          msg: 'Strategy run job no longer executable',
          runId: run.id,
          jobId: lease.jobId,
        });
        return;
      }
      const next = await this.jobs.retry(lease, errorName(e), clock());
      this.log.error({
        msg:
          next === 'failed'
            ? 'Strategy run job failed on its last attempt; run paused'
            : 'Strategy run step failed',
        runId: run.id,
        jobId: lease.jobId,
        next,
        error: errorName(e),
      });
    }
  }
}

import { randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  ScheduledJobs,
  type JobRunOutcome,
  type ScheduledJob,
} from '../../common/jobs/scheduled-jobs';
import { APP_ENV } from '../../config/constants';
import type { AppEnv } from '../../config/env.schema';
import { retentionBoundary } from './growth-time';
import { GrowthRepository } from './growth.repository';

/** One leased pass. A second process skips until the lease expires. */
@Injectable()
export class GrowthRollupService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(GrowthRollupService.name);
  private readonly owner = randomUUID();
  private readonly job: ScheduledJob;

  constructor(
    private readonly repository: GrowthRepository,
    @Inject(APP_ENV) private readonly env: AppEnv,
    jobs: ScheduledJobs,
  ) {
    this.job = jobs.register({
      name: 'growth-rollup',
      intervalMs: env.GROWTH_ROLLUP_INTERVAL_MS,
      firstRunAfterMs: 0,
      run: () => this.rollup(),
    });
  }

  onModuleInit() {
    this.job.start();
  }

  onModuleDestroy() {
    this.job.stop();
  }

  tick(): Promise<JobRunOutcome> {
    return this.job.run();
  }

  private async rollup(): Promise<void> {
    let leased = false;
    try {
      const lease = await this.repository.claimRollup(this.owner);
      if (!lease.acquired) return;
      leased = true;
      const now = new Date();
      const boundary = retentionBoundary(
        now,
        this.env.GROWTH_RAW_RETENTION_DAYS,
      );
      // Raw pageviews are added into the permanent daily totals in the same
      // transaction that deletes them. Visitor ids are kept so "new visitors"
      // stays countable for every date range.
      await this.repository.rollupPageviews(
        now,
        boundary.cutoff,
        boundary.purgeBefore,
      );
      await this.repository.markCheckpoint('rollup');
    } finally {
      try {
        if (leased) await this.repository.releaseRollup(this.owner);
      } catch (error) {
        // The lease expires on its own, so a failed release only delays the next pass.
        this.logger.warn(
          `Growth rollup lease will expire after release failure: error=${error instanceof Error ? error.name : 'Error'}`,
        );
      }
    }
  }
}

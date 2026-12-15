import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import {
  ScheduledJobs,
  type ScheduledJob,
} from '../common/jobs/scheduled-jobs';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { strategyWorkersEnabled } from './enabled';
import { StrategyRunScheduler } from './run-scheduler';

/**
 * Queues, claims and steps due strategy paper runs every minute when
 * STRATEGY_PAPER_ENABLED is on. Every process may run it: jobs and their
 * leases live in Postgres (`run-jobs.store.ts`), so workers never double-step.
 */
@Injectable()
export class StrategyWorker implements OnModuleInit {
  readonly job: ScheduledJob;

  constructor(
    @Inject(APP_ENV) env: AppEnv,
    scheduler: StrategyRunScheduler,
    jobs: ScheduledJobs,
  ) {
    this.job = jobs.register({
      name: 'strategy-runs',
      intervalMs: 60_000,
      // The preview has no separate worker process; strategy runs are paper only.
      runInPreview: true,
      enabled: () => strategyWorkersEnabled(env),
      run: () => scheduler.tick(),
    });
  }

  onModuleInit() {
    this.job.start();
  }
}

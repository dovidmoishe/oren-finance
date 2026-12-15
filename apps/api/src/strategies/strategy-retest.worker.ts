import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import {
  ScheduledJobs,
  type ScheduledJob,
} from '../common/jobs/scheduled-jobs';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { strategyWorkersEnabled } from './enabled';
import { StrategyRetester } from './strategy-retester';

/** Retests running strategy paper runs monthly, after a trading day's close, behind the same switch as the runs. */
@Injectable()
export class StrategyRetestWorker implements OnModuleInit {
  readonly job: ScheduledJob;

  constructor(
    @Inject(APP_ENV) env: AppEnv,
    retester: StrategyRetester,
    jobs: ScheduledJobs,
  ) {
    this.job = jobs.register({
      name: 'strategy-retest',
      intervalMs: 15 * 60_000,
      // Paper only: it runs a test on past prices and never changes a run.
      runInPreview: true,
      enabled: () => strategyWorkersEnabled(env),
      run: () => retester.tick(),
    });
  }

  onModuleInit() {
    this.job.start();
  }
}

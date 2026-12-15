import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import {
  ScheduledJobs,
  type ScheduledJob,
} from '../common/jobs/scheduled-jobs';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { strategyWorkersEnabled } from './enabled';
import { StrategyTestService } from './strategy-tests.service';

/** Recovers abandoned historical tests even when no clients are connected. */
@Injectable()
export class StrategyTestRecoveryWorker implements OnModuleInit {
  readonly job: ScheduledJob;

  constructor(
    @Inject(APP_ENV) env: AppEnv,
    tests: StrategyTestService,
    jobs: ScheduledJobs,
  ) {
    this.job = jobs.register({
      name: 'strategy-test-recovery',
      intervalMs: 60_000,
      // Paper only, like the runs it watches; it never changes a run.
      runInPreview: true,
      enabled: () => strategyWorkersEnabled(env),
      run: () => tests.recover(),
    });
  }

  onModuleInit() {
    this.job.start();
  }
}

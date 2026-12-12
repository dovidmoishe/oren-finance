import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import {
  ScheduledJobs,
  type ScheduledJob,
} from '../common/jobs/scheduled-jobs';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { strategyWorkersEnabled } from './enabled';
import { StrategyWatcher } from './strategy-watcher';

/** Watches running strategy paper runs after each trading day's close, behind the same switch as the runs. */
@Injectable()
export class StrategyWatchWorker implements OnModuleInit {
  readonly job: ScheduledJob;

  constructor(
    @Inject(APP_ENV) env: AppEnv,
    watcher: StrategyWatcher,
    jobs: ScheduledJobs,
  ) {
    this.job = jobs.register({
      name: 'strategy-watch',
      intervalMs: 10 * 60_000,
      // Paper only, like the runs it watches; it never changes a run.
      runInPreview: true,
      enabled: () => strategyWorkersEnabled(env),
      run: () => watcher.tick(),
    });
  }

  onModuleInit() {
    this.job.start();
  }
}

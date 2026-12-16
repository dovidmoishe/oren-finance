import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import {
  ScheduledJobs,
  type ScheduledJob,
} from '../common/jobs/scheduled-jobs';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { strategyWorkersEnabled } from './enabled';
import { StrategyWhatIfs } from './strategy-what-if';

/** Measures paper trades and skipped orders against the opposite choice, behind the same switch as the runs. */
@Injectable()
export class StrategyWhatIfWorker implements OnModuleInit {
  readonly job: ScheduledJob;

  constructor(
    @Inject(APP_ENV) env: AppEnv,
    whatIfs: StrategyWhatIfs,
    jobs: ScheduledJobs,
  ) {
    this.job = jobs.register({
      name: 'strategy-what-if',
      intervalMs: 30 * 60_000,
      // Paper only and read-only towards runs; closes change once a day.
      runInPreview: true,
      enabled: () => strategyWorkersEnabled(env),
      run: () => whatIfs.tick(),
    });
  }

  onModuleInit() {
    this.job.start();
  }
}

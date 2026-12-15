import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  ScheduledJobs,
  type ScheduledJob,
} from '../../common/jobs/scheduled-jobs';
import { APP_ENV } from '../../config/constants';
import type { AppEnv } from '../../config/env.schema';
import { strategyWorkersEnabled } from '../enabled';
import { MandateAuthority } from './mandate-authority';

/** The way out of `running`: frees slots held by jobs whose lease lapsed. */
@Injectable()
export class MandateReaperWorker implements OnModuleInit {
  readonly job: ScheduledJob;
  private readonly logger = new Logger(MandateReaperWorker.name);

  constructor(
    @Inject(APP_ENV) env: AppEnv,
    authority: MandateAuthority,
    jobs: ScheduledJobs,
  ) {
    this.job = jobs.register({
      name: 'strategy-mandate-reaper',
      intervalMs: 60_000,
      // Mandates are paper and research only; reaping moves no money.
      runInPreview: true,
      enabled: () => strategyWorkersEnabled(env),
      run: async () => {
        const moved = await authority.abandonLapsedJobs();
        if (moved)
          this.logger.log({ msg: 'abandoned lapsed mandate jobs', moved });
      },
    });
  }

  onModuleInit() {
    this.job.start();
  }
}

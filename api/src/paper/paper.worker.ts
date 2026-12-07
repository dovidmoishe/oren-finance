import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import {
  ScheduledJobs,
  type ScheduledJob,
} from '../common/jobs/scheduled-jobs';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { PaperService } from './paper.service';
import { PreviewBenchmark } from './preview-benchmark';

/**
 * Steps paper runs every 15 seconds when PAPER_TRADING_ENABLED is on. On the
 * benchmark's preview it polls the preview cohort every minute instead.
 */
@Injectable()
export class PaperWorker implements OnModuleInit {
  readonly runs: ScheduledJob;
  readonly previewBenchmark: ScheduledJob;

  constructor(
    @Inject(APP_ENV) env: AppEnv,
    service: PaperService,
    benchmark: PreviewBenchmark,
    jobs: ScheduledJobs,
  ) {
    this.runs = jobs.register({
      name: 'paper-runs',
      intervalMs: 15_000,
      enabled: () => env.PAPER_TRADING_ENABLED && !benchmark.enabled,
      run: () => service.tick(),
    });
    this.previewBenchmark = jobs.register({
      name: 'paper-preview-benchmark',
      intervalMs: 60_000,
      // The preview has no separate worker process; the cohort is paper only.
      runInPreview: true,
      enabled: () => benchmark.enabled,
      run: () => benchmark.poll(),
    });
  }

  onModuleInit() {
    this.runs.start();
    this.previewBenchmark.start();
  }
}

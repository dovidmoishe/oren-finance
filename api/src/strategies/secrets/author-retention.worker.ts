import { Injectable, OnModuleInit } from '@nestjs/common';
import {
  ScheduledJobs,
  type ScheduledJob,
} from '../../common/jobs/scheduled-jobs';
import { AuthorHistoryRepository } from './author-history.repository';

@Injectable()
export class AuthorRetentionWorker implements OnModuleInit {
  readonly job: ScheduledJob;
  constructor(history: AuthorHistoryRepository, jobs: ScheduledJobs) {
    this.job = jobs.register({
      name: 'strategy-author-retention',
      intervalMs: 3600000,
      run: async () => {
        await history.redactBatch(100, 30);
      },
    });
  }
  onModuleInit() {
    this.job.start();
  }
}

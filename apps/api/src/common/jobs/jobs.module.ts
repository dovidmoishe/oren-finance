import { Global, Module } from '@nestjs/common';
import { ScheduledJobs } from './scheduled-jobs';

/** Global so any module's worker can register without importing it. */
@Global()
@Module({
  providers: [ScheduledJobs],
  exports: [ScheduledJobs],
})
export class JobsModule {}

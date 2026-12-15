import { Controller, Get } from '@nestjs/common';
import { ScheduledJobs, type JobStatus } from '../common/jobs/scheduled-jobs';
import { HealthService, type HealthResponse } from './health.service';
import { Public } from '../auth/public.decorator';

// Public: load balancers and uptime checks probe health without a session.
@Public()
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthService,
    private readonly jobs: ScheduledJobs,
  ) {}

  /** Process liveness only: safe for container restart checks. */
  @Get('live')
  live() {
    return { status: 'ok' as const };
  }

  /** Database readiness only: provider degradation should not restart API. */
  @Get('ready')
  ready() {
    return this.health.ready();
  }

  /** Background job heartbeats: names, timings and error class names only. */
  @Get('jobs')
  jobStatus(): { jobs: JobStatus[] } {
    return { jobs: this.jobs.status() };
  }

  @Get()
  check(): Promise<HealthResponse> {
    return this.health.check();
  }
}

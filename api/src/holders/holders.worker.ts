import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  ScheduledJobs,
  type JobRunOutcome,
  type ScheduledJob,
} from '../common/jobs/scheduled-jobs';
import { HoldersRepository } from './holders.repository';
import { HoldersService } from './holders.service';

const HOUR = 3_600_000;
/** A read starts tracking a mint; the daily snapshot keeps it tracked, up to the cap below. */
const TRACK_FOR_MS = 30 * 24 * HOUR;
/** Bounds credits per pass: one Token Info call per mint per day. */
export const MAX_TRACKED_MINTS = 200;

/**
 * Keeps one Token Info snapshot a day for every tracked mint (one an agent
 * read started tracking), so growth has history to compare against. Runs every six hours and
 * skips mints already fetched this UTC day, so each mint costs one call a day.
 */
@Injectable()
export class HoldersWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HoldersWorker.name);
  private readonly job: ScheduledJob;

  constructor(
    private readonly repository: HoldersRepository,
    private readonly holders: HoldersService,
    jobs: ScheduledJobs,
  ) {
    this.job = jobs.register({
      name: 'token-holder-snapshots',
      intervalMs: 6 * HOUR,
      run: () => this.snapshot(),
    });
  }

  onModuleInit() {
    if (this.holders.configured) this.job.start();
  }

  onModuleDestroy() {
    this.job.stop();
  }

  tick(): Promise<JobRunOutcome> {
    return this.job.run();
  }

  /** One mint's failure is logged and the pass goes on. */
  async snapshot(now = Date.now()): Promise<void> {
    const mints = await this.repository.trackedMints(
      new Date(now - TRACK_FOR_MS),
      MAX_TRACKED_MINTS,
    );
    let failed = 0;
    for (const mint of mints) {
      try {
        await this.holders.refresh(mint, now, true);
      } catch (error) {
        failed++;
        this.logger.warn(
          `Holder snapshot failed: mint=${mint} ${error instanceof Error ? error.message : 'unknown error'}`,
        );
      }
    }
    if (failed)
      this.logger.warn(`Holder snapshots: ${failed}/${mints.length} failed`);
  }
}

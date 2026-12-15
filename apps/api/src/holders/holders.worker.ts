import { TokensService } from '../tokens/tokens.service';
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
export const MAX_TRACKED_MINTS = 200;
export function catalogBatch(ids: string[], now: number) {
  const sorted = [...new Set(ids)].sort();
  const batches = Math.max(4, Math.ceil(sorted.length / MAX_TRACKED_MINTS));
  const slot = Math.floor(now / (6 * HOUR)) % batches;
  return sorted.filter((_, i) => i % batches === slot);
}

@Injectable()
export class HoldersWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HoldersWorker.name);
  private readonly job: ScheduledJob;

  constructor(
    private readonly repository: HoldersRepository,
    private readonly holders: HoldersService,
    jobs: ScheduledJobs,
    private readonly tokens: TokensService,
  ) {
    this.job = jobs.register({
      name: 'token-holder-snapshots',
      intervalMs: 6 * HOUR,
      firstRunAfterMs: 60_000,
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
    await this.repository.prune();
    const catalog = await this.tokens.getStocks();
    const ids = catalogBatch(
      catalog.map((stock) => stock.id),
      now,
    );
    let covered = 0;
    for (const assetId of ids) {
      try {
        if (await this.holders.collect(assetId, now)) covered++;
      } catch (error) {
        this.logger.warn({
          assetId,
          error: error instanceof Error ? error.name : 'unknown',
        });
      }
    }
    this.logger.log({
      job: 'token-holder-snapshots',
      catalog: catalog.length,
      scheduled: ids.length,
      covered,
    });
  }
}

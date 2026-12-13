import {
  Controller,
  Get,
  Header,
  NotFoundException,
  Inject,
  Injectable,
  OnModuleInit,
} from '@nestjs/common';
import { Public } from '../../auth/public.decorator';
import { APP_ENV } from '../../config/constants';
import type { AppEnv } from '../../config/env.schema';
import {
  ScheduledJobs,
  type ScheduledJob,
} from '../../common/jobs/scheduled-jobs';
import { COINGECKO_ETF_COINS } from '../../coingecko/coingecko.client';
import { rawToUiNumber } from '../../common/amount';
import { TokensStrategyMarket } from '../market';
import { ArenaRepository } from './arena.repository';
import { latestSession, seasonId } from './engine';
@Injectable()
export class ArenaWorker implements OnModuleInit {
  readonly job: ScheduledJob;
  constructor(
    @Inject(APP_ENV) env: AppEnv,
    jobs: ScheduledJobs,
    repo: ArenaRepository,
    market: TokensStrategyMarket,
  ) {
    this.job = jobs.register({
      name: 'bench-arena',
      intervalMs: 1800000,
      enabled: () => env.BENCH_ARENA_ENABLED,
      run: async () => {
        const now = new Date();
        if ((await repo.latest())?.session === latestSession(+now)) return;
        const bars = await market.sessionCloses(
          { assetId: 'QQQ', coingeckoId: COINGECKO_ETF_COINS.QQQ },
          now,
          61,
        );
        await repo.record(bars);
      },
    });
  }
  onModuleInit() {
    this.job.start();
  }
}
@Controller('bench')
export class ArenaController {
  constructor(
    @Inject(APP_ENV) private readonly env: AppEnv,
    private readonly repo: ArenaRepository,
  ) {}
  // Only fixed public research accounts are in this table.
  @Public()
  @Get('arena')
  @Header('Cache-Control', 'private, no-store')
  async read() {
    if (!this.env.BENCH_PUBLIC_ENABLED) throw new NotFoundException();
    const enabled = this.env.BENCH_ARENA_ENABLED;
    const frame = enabled ? await this.repo.latest() : undefined;
    return {
      published: true,
      seasonId,
      enabled,
      session: frame?.session ?? null,
      accounts:
        frame?.accounts.map(({ id, target, equity }, i) => ({
          equityWithFees: rawToUiNumber(frame.withFees[i].equity, 6),
          id,
          target,
          equity: rawToUiNumber(equity, 6),
        })) ?? [],
    };
  }
}

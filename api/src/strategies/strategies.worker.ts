import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { APP_ENV } from '../config/constants';
import { backgroundWorkersEnabled } from '../config/deployment';
import type { AppEnv } from '../config/env.schema';
import { strategiesEnabled } from './enabled';
import { StrategyRunner } from './runner';

/** Steps due strategy paper runs every minute when STRATEGY_PAPER_ENABLED is on. */
@Injectable()
export class StrategyWorker implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(StrategyWorker.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(
    @Inject(APP_ENV) private readonly env: AppEnv,
    private readonly runner: StrategyRunner,
  ) {}

  onModuleInit() {
    // The preview has no separate worker process; elsewhere only the worker deployment steps runs.
    const preview = this.env.DEPLOYMENT_ENV === 'preview';
    if (
      !strategiesEnabled(this.env) ||
      (!preview && !backgroundWorkersEnabled())
    )
      return;
    this.timer = setInterval(() => {
      this.running ??= this.runner
        .tick()
        .catch(() => this.log.error('Strategy worker tick failed'))
        .finally(() => {
          this.running = undefined;
        });
    }, 60_000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.running;
  }
}

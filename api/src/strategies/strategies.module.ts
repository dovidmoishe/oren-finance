import { Module } from '@nestjs/common';
import { CoinGeckoModule } from '../coingecko/coingecko.module';
import { StrategiesController } from './strategies.controller';
import { JupiterClientModule } from '../execution/jupiter/jupiter-client.module';
import { TokensModule } from '../tokens/tokens.module';
import { TokensStrategyMarket } from './market';
import { STRATEGY_MARKET, StrategyRunner } from './runner';
import { StrategySandbox } from './sandbox';
import { StrategyWorker } from './strategies.worker';
import { StrategyRunStore } from './strategy-runs.store';
import { StrategyStepStore } from './strategy-steps.store';
import {
  STRATEGY_SANDBOX,
  StrategyVersionStore,
} from './strategy-versions.store';

/**
 * Strategy templates: the sandbox, the store, and paper runs on real quotes.
 * The worker only steps runs when STRATEGY_PAPER_ENABLED is on.
 */
@Module({
  imports: [TokensModule, JupiterClientModule, CoinGeckoModule],
  controllers: [StrategiesController],
  providers: [
    { provide: STRATEGY_SANDBOX, useFactory: () => StrategySandbox.create() },
    StrategyVersionStore,
    StrategyRunStore,
    StrategyStepStore,
    TokensStrategyMarket,
    { provide: STRATEGY_MARKET, useExisting: TokensStrategyMarket },
    StrategyRunner,
    StrategyWorker,
  ],
  exports: [
    STRATEGY_SANDBOX,
    StrategyVersionStore,
    StrategyRunStore,
    StrategyStepStore,
    StrategyRunner,
    TokensStrategyMarket,
  ],
})
export class StrategiesModule {}

import { Module } from '@nestjs/common';
import { StrategySandbox } from './sandbox';
import { STRATEGY_SANDBOX, StrategyStore } from './strategy.store';

/** Strategy templates: the sandbox and the store. Not imported by the app until the agent tool and run engine use it. */
@Module({
  providers: [
    { provide: STRATEGY_SANDBOX, useFactory: () => StrategySandbox.create() },
    StrategyStore,
  ],
  exports: [STRATEGY_SANDBOX, StrategyStore],
})
export class StrategiesModule {}

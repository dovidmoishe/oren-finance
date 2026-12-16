import { ArenaController, ArenaWorker } from './arena/arena';
import { ArenaRepository } from './arena/arena.repository';
import { STRATEGY_SECRETS_PROVIDERS } from './secrets';
import { StrategyRunScheduler } from './run-scheduler';
import { StrategyRunJobStore } from './run-jobs.store';
import { AuthorHistoryRepository } from './secrets/author-history.repository';
import { AuthorRetentionWorker } from './secrets/author-retention.worker';
import { StrategyTestRecoveryWorker } from './strategy-test-recovery.worker';
import { Module } from '@nestjs/common';
import { AgentLoopModule } from '../agent-loop/agent-loop.module';
import { CoinGeckoModule } from '../coingecko/coingecko.module';
import { StrategiesController } from './strategies.controller';
import { JupiterClientModule } from '../execution/jupiter/jupiter-client.module';
import { TokensModule } from '../tokens/tokens.module';
import { TokensStrategyMarket } from './market';
import { StrategyPriceSources } from './price-sources';
import { StrategyRunner } from './runner';
import { STRATEGY_MARKET } from './strategy-market';
import { StrategySandbox } from './sandbox';
import { StrategyWorker } from './strategies.worker';
import { StrategyDraftsController } from './strategy-drafts.controller';
import { StrategyDraftService } from './strategy-drafts.service';
import { StrategyDraftStore } from './strategy-drafts.store';
import { StrategyDraftWorker } from './strategy-drafts.worker';
import { StrategyTestData } from './strategy-test-data';
import { StrategyTestsController } from './strategy-tests.controller';
import { StrategyTestService } from './strategy-tests.service';
import { StrategyTestStore } from './strategy-tests.store';
import { StrategyRunStore } from './strategy-runs.store';
import { StrategyStepStore } from './strategy-steps.store';
import {
  STRATEGY_SANDBOX,
  StrategyVersionStore,
} from './strategy-versions.store';

import { AgentModelsModule } from '../agent/models/agent-models.module';
import { StrategyFindingsController } from './strategy-findings.controller';
import { StrategyFindingsService } from './strategy-findings.service';
import { StrategyRetestWorker } from './strategy-retest.worker';
import { StrategyRetester } from './strategy-retester';
import { StrategyWatchStore } from './strategy-watch.store';
import { StrategyWatchWorker } from './strategy-watch.worker';
import { StrategyWatcher } from './strategy-watcher';
import { StrategyWhatIfStore } from './strategy-what-if.store';
import { StrategyWhatIfs } from './strategy-what-if';
import { StrategyWhatIfWorker } from './strategy-what-if.worker';
/**
 * Strategy templates: the sandbox, the store, and paper runs on real quotes.
 * The worker only steps runs when STRATEGY_PAPER_ENABLED is on.
 */
@Module({
  imports: [
    TokensModule,
    JupiterClientModule,
    CoinGeckoModule,
    AgentLoopModule,
    AgentModelsModule,
  ],
  controllers: [
    ArenaController,
    StrategiesController,
    StrategyDraftsController,
    StrategyTestsController,
    StrategyFindingsController,
  ],
  providers: [
    ArenaWorker,
    ArenaRepository,
    ...STRATEGY_SECRETS_PROVIDERS,
    StrategyRunJobStore,
    StrategyRunScheduler,
    StrategyTestRecoveryWorker,
    AuthorHistoryRepository,
    AuthorRetentionWorker,
    { provide: STRATEGY_SANDBOX, useFactory: () => StrategySandbox.create() },
    StrategyVersionStore,
    StrategyRunStore,
    StrategyStepStore,
    TokensStrategyMarket,
    { provide: STRATEGY_MARKET, useExisting: TokensStrategyMarket },
    StrategyPriceSources,
    StrategyRunner,
    StrategyWorker,
    StrategyDraftStore,
    StrategyDraftWorker,
    StrategyDraftService,
    StrategyTestStore,
    StrategyTestData,
    StrategyTestService,
    StrategyWatchStore,
    StrategyWatcher,
    StrategyWatchWorker,
    StrategyRetester,
    StrategyRetestWorker,
    StrategyFindingsService,
    StrategyWhatIfStore,
    StrategyWhatIfs,
    StrategyWhatIfWorker,
  ],
  exports: [
    STRATEGY_SANDBOX,
    StrategyVersionStore,
    StrategyRunStore,
    StrategyStepStore,
    StrategyRunner,
    TokensStrategyMarket,
    StrategyDraftService,
    StrategyWatchStore,
    StrategyTestStore,
    StrategyWhatIfStore,
  ],
})
export class StrategiesModule {}

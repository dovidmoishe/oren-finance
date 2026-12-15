import { MandatesModule } from './mandates/mandates.module';
import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JobsModule } from '../common/jobs/jobs.module';
import { APP_ENV, DRIZZLE } from '../config/constants';
import { JupiterClient } from '../execution/jupiter/jupiter.client';
import { JupiterGateway } from '../execution/jupiter/jupiter-gateway';
import { TokensClient } from '../tokens/tokens.client';
import { StrategyRunner } from './runner';
import { StrategiesController } from './strategies.controller';
import { StrategiesModule } from './strategies.module';
import { StrategyWorker } from './strategies.worker';
import { StrategyDraftsController } from './strategy-drafts.controller';
import { StrategyDraftWorker } from './strategy-drafts.worker';

jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

/** Stand-ins for the global config and database modules. */
@Global()
@Module({
  providers: [
    {
      provide: APP_ENV,
      useValue: {
        STRATEGY_PAPER_ENABLED: false,
        STRATEGY_USERS: [],
        PRIVY_APP_ID: 'app',
        PRIVY_APP_SECRET: 'secret',
      },
    },
    { provide: DRIZZLE, useValue: {} },
  ],
  exports: [APP_ENV, DRIZZLE],
})
class TestGlobals {}

describe('StrategiesModule', () => {
  it('wires the controller, runner and worker', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [TestGlobals, JobsModule, StrategiesModule, MandatesModule],
    })
      .overrideProvider(TokensClient)
      .useValue({})
      .overrideProvider(JupiterClient)
      .useValue({})
      .overrideProvider(JupiterGateway)
      .useValue({})
      .compile();
    expect(moduleRef.get(StrategiesController)).toBeInstanceOf(
      StrategiesController,
    );
    expect(moduleRef.get(StrategyRunner)).toBeInstanceOf(StrategyRunner);
    // The worker stays idle with STRATEGY_PAPER_ENABLED off.
    const worker = moduleRef.get(StrategyWorker);
    worker.onModuleInit();
    expect(worker.job.status().scheduled).toBe(false);
    expect(moduleRef.get(StrategyDraftsController)).toBeInstanceOf(
      StrategyDraftsController,
    );
    // Drafting stays off too, and says so to the chat tools.
    const drafts = moduleRef.get(StrategyDraftWorker);
    drafts.onModuleInit();
    expect(drafts.job.status().scheduled).toBe(false);
    expect(drafts.available()).toBe(false);
    await moduleRef.close();
  });
});

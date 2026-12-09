import { NotFoundException } from '@nestjs/common';
import type { AppEnv } from '../config/env.schema';
import { StrategiesController } from './strategies.controller';
import type { TokensStrategyMarket } from './market';
import type { StrategyRunStore } from './strategy-runs.store';
import type { StrategyStepStore } from './strategy-steps.store';
import type { StrategyVersionStore } from './strategy-versions.store';

describe('StrategiesController', () => {
  it('refuses a version the user cannot run before resolving any assets', async () => {
    const store = {
      assertCanStart: jest.fn().mockRejectedValue(new NotFoundException()),
      startRun: jest.fn(),
    };
    const market = { resolve: jest.fn() };
    const controller = new StrategiesController(
      store as unknown as StrategyRunStore,
      {} as StrategyStepStore,
      {} as StrategyVersionStore,
      market as unknown as TokensStrategyMarket,
      { STRATEGY_PAPER_ENABLED: true } as unknown as AppEnv,
    );
    await expect(
      controller.start(
        {
          versionId: '00000000-0000-4000-8000-000000000000',
          assets: ['qqq', 'spy'],
        },
        'mallory',
      ),
    ).rejects.toThrow(NotFoundException);
    expect(store.assertCanStart).toHaveBeenCalledWith(
      'mallory',
      '00000000-0000-4000-8000-000000000000',
      'paper',
    );
    expect(market.resolve).not.toHaveBeenCalled();
    expect(store.startRun).not.toHaveBeenCalled();
  });
});

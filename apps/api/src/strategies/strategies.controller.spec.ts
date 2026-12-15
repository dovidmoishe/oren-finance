import type { StrategyTestStore } from './strategy-tests.store';
import type { StrategyRunJobStore } from './run-jobs.store';
import { NotFoundException } from '@nestjs/common';
import type { AppEnv } from '../config/env.schema';
import { StrategiesController } from './strategies.controller';
import type { StrategyPriceSources } from './price-sources';
import type { StrategyRunStore } from './strategy-runs.store';
import type { StrategyStepStore } from './strategy-steps.store';
import type { StrategyVersionStore } from './strategy-versions.store';

describe('StrategiesController', () => {
  it('refuses a version the user cannot run before resolving any assets', async () => {
    const store = {
      assertCanStart: jest.fn().mockRejectedValue(new NotFoundException()),
      startRun: jest.fn(),
    };
    const prices = { forRun: jest.fn() };
    const controller = new StrategiesController(
      store as unknown as StrategyRunStore,
      {} as StrategyStepStore,
      {} as StrategyRunJobStore,
      {} as StrategyVersionStore,
      prices as unknown as StrategyPriceSources,
      {} as StrategyTestStore,
      { STRATEGY_PAPER_ENABLED: true, STRATEGY_USERS: [] } as unknown as AppEnv,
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
    expect(prices.forRun).not.toHaveBeenCalled();
    expect(store.startRun).not.toHaveBeenCalled();
  });

  it('refuses to start when the preferred coin changed since the owner’s replay', async () => {
    const store = { assertCanStart: jest.fn(), startRun: jest.fn() };
    const prices = {
      forRun: () => Promise.resolve({ NVDA: { coingeckoId: 'new-coin' } }),
    };
    const tests = {
      get: (id: string, owner: string) => {
        if (owner !== 'alice' || id !== 'saved')
          return Promise.reject(new NotFoundException());
        return Promise.resolve({
          versionId: 'v1',
          status: 'done',
          result: {
            sources: [
              { asset: 'NVDA', source: 'coingecko', coingeckoId: 'old-coin' },
            ],
          },
        });
      },
    };
    const controller = new StrategiesController(
      store as unknown as StrategyRunStore,
      {} as StrategyStepStore,
      {} as StrategyRunJobStore,
      {} as StrategyVersionStore,
      prices as unknown as StrategyPriceSources,
      tests as unknown as StrategyTestStore,
      { STRATEGY_PAPER_ENABLED: true, STRATEGY_USERS: [] } as unknown as AppEnv,
    );
    const body = { versionId: 'v1', assets: ['NVDA'], sourceTestId: 'saved' };
    await expect(controller.start(body, 'alice')).rejects.toThrow(
      'no longer match',
    );
    await expect(controller.start(body, 'bob')).rejects.toThrow(
      NotFoundException,
    );
    expect(store.startRun).not.toHaveBeenCalled();
  });

  it('shows strategies only to listed users while they are off for everyone', async () => {
    const store = { listRuns: jest.fn().mockResolvedValue([]) };
    const controller = new StrategiesController(
      store as unknown as StrategyRunStore,
      {} as StrategyStepStore,
      {} as StrategyRunJobStore,
      {} as StrategyVersionStore,
      {} as StrategyPriceSources,
      {} as StrategyTestStore,
      {
        STRATEGY_PAPER_ENABLED: false,
        STRATEGY_USERS: ['did:privy:owner'],
      } as unknown as AppEnv,
    );
    expect(controller.access('did:privy:owner')).toEqual({ enabled: true });
    expect(controller.access('did:privy:other')).toEqual({ enabled: false });
    await expect(controller.runs('did:privy:owner')).resolves.toEqual({
      runs: [],
    });
    await expect(controller.runs('did:privy:other')).rejects.toThrow(
      NotFoundException,
    );
  });
});

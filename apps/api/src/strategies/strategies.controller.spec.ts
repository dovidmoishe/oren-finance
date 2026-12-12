import type { StrategyRunJobStore } from './run-jobs.store';
import { NotFoundException } from '@nestjs/common';
import type { AppEnv } from '../config/env.schema';
import { StrategiesController } from './strategies.controller';
import type { PaperRunStarter } from './paper-run-starter';
import type { StrategyRunStore } from './strategy-runs.store';
import type { StrategyStepStore } from './strategy-steps.store';
import type { StrategyVersionStore } from './strategy-versions.store';

describe('StrategiesController', () => {
  it('shows strategies only to listed users while they are off for everyone', async () => {
    const store = { listRuns: jest.fn().mockResolvedValue([]) };
    const controller = new StrategiesController(
      store as unknown as StrategyRunStore,
      {} as StrategyStepStore,
      {} as StrategyRunJobStore,
      {} as StrategyVersionStore,
      {} as PaperRunStarter,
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

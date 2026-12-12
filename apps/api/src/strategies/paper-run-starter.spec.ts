import { NotFoundException } from '@nestjs/common';
import { PaperRunStarter } from './paper-run-starter';
import type { StrategyPriceSources } from './price-sources';
import type { StrategyRunStore } from './strategy-runs.store';
import type { StrategyTestStore } from './strategy-tests.store';

describe('PaperRunStarter', () => {
  it('refuses a version the user cannot run before resolving any assets', async () => {
    const store = {
      assertCanStart: jest.fn().mockRejectedValue(new NotFoundException()),
      startRun: jest.fn(),
    };
    const prices = { forRun: jest.fn() };
    const starter = new PaperRunStarter(
      store as unknown as StrategyRunStore,
      prices as unknown as StrategyPriceSources,
      {} as StrategyTestStore,
    );
    await expect(
      starter.start('mallory', {
        versionId: '00000000-0000-4000-8000-000000000000',
        assets: ['qqq', 'spy'],
      }),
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
    const starter = new PaperRunStarter(
      store as unknown as StrategyRunStore,
      prices as unknown as StrategyPriceSources,
      tests as unknown as StrategyTestStore,
    );
    const input = { versionId: 'v1', assets: ['NVDA'], sourceTestId: 'saved' };
    await expect(starter.start('alice', input)).rejects.toThrow(
      'no longer match',
    );
    await expect(starter.start('bob', input)).rejects.toThrow(
      NotFoundException,
    );
    expect(store.startRun).not.toHaveBeenCalled();
  });
});

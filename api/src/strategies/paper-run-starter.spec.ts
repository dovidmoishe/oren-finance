import { NotFoundException } from '@nestjs/common';
import type { TokensStrategyMarket } from './market';
import { PaperRunStarter } from './paper-run-starter';
import type { StrategyRunStore } from './strategy-runs.store';

describe('PaperRunStarter', () => {
  it('refuses a version the user cannot run before resolving any assets', async () => {
    const store = {
      assertCanStart: jest.fn().mockRejectedValue(new NotFoundException()),
      startRun: jest.fn(),
    };
    const market = { resolve: jest.fn() };
    const starter = new PaperRunStarter(
      store as unknown as StrategyRunStore,
      market as unknown as TokensStrategyMarket,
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
    expect(market.resolve).not.toHaveBeenCalled();
    expect(store.startRun).not.toHaveBeenCalled();
  });
});

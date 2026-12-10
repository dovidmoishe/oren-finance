import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  InvalidDraftError,
  StrategyDraftService,
} from './strategy-drafts.service';
import type { StrategyDraftStore } from './strategy-drafts.store';
import type { StrategyDraftWorker } from './strategy-drafts.worker';
import type { StrategyVersionStore } from './strategy-versions.store';

describe('StrategyDraftService assets', () => {
  let dir: string;
  let created: unknown[];
  let service: StrategyDraftService;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'oren-history-'));
    for (const t of ['QQQ', 'XLK', 'NVDA'])
      writeFileSync(join(dir, `tiingo-${t}-1998-01-01-2026-11-28.json`), '{}');
    created = [];
    const drafts = {
      create: (row: unknown) => {
        created.push(row);
        return Promise.resolve({
          ...(row as object),
          id: 'd1',
          status: 'drafting',
          reason: null,
          progress: null,
          versionId: null,
          discardedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      },
    } as unknown as StrategyDraftStore;
    const worker = {
      available: () => true,
      kick: () => {},
    } as unknown as StrategyDraftWorker;
    // XLK has long history but no tokenized version in the catalog.
    const market = {
      resolve: (tickers: string[]) =>
        Promise.resolve(
          Object.fromEntries(
            tickers
              .filter((t) => t !== 'XLK')
              .map((t) => [t, { assetId: t.toLowerCase(), mint: `${t}-mint` }]),
          ),
        ),
    };
    service = new StrategyDraftService(
      drafts,
      {} as StrategyVersionStore,
      worker,
      { STRATEGY_HISTORY_DIR: dir } as never,
      market,
    );
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('refuses a stock Oren cannot trade as a token, even with history', async () => {
    const attempt = service.create({
      ownerId: 'ana',
      thesis: 'Rotate between tech and the index',
      assets: ['QQQ', 'xlk'],
    });
    await expect(attempt).rejects.toBeInstanceOf(InvalidDraftError);
    await expect(attempt).rejects.toThrow(
      "Oren can't trade XLK as a tokenized stock, so a strategy can't hold it. Call listStrategyAssets for the ones it can.",
    );
    expect(created).toHaveLength(0);
  });

  it('drafts with stocks that have history and trade as tokens', async () => {
    await service.create({
      ownerId: 'ana',
      thesis: 'Rotate between NVDA and the index',
      assets: ['QQQ', 'NVDA'],
    });
    expect(created).toEqual([
      expect.objectContaining({ assets: ['QQQ', 'NVDA'] }),
    ]);
  });

  it('lists only stocks a strategy can hold, not reference-only benchmarks', () => {
    expect(service.assetUniverse().map((e) => e.ticker)).toEqual([
      'NVDA',
      'QQQ',
    ]);
  });
});

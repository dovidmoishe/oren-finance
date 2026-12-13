import {
  parseHoldersChart,
  parseTokenHolders,
} from '../coingecko/coingecko.client';
import type { HolderDay } from './holder-read';
import { HoldersService, INFO_REFRESH_MS } from './holders.service';

const NVDAX = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const STOCK = { id: 'nvda', ticker: 'NVDA' };

function build(overrides: {
  coinId?: string | null;
  lastFetch?: Date | null;

  history?: HolderDay[];
  info?: unknown;
  chartError?: Error;
}) {
  const coingecko = {
    configured: true,
    topHolders: jest.fn().mockResolvedValue(null),
    coinIdByContract: jest
      .fn()
      .mockResolvedValue(
        overrides.coinId === undefined ? 'nvidia-xstock' : overrides.coinId,
      ),
    tokenHolders: jest
      .fn()
      .mockResolvedValue(
        overrides.info === undefined
          ? { count: 238_591, top10Pct: 65.37, updatedAt: new Date() }
          : overrides.info,
      ),
    holdersChart: overrides.chartError
      ? jest.fn().mockRejectedValue(overrides.chartError)
      : jest.fn().mockResolvedValue([
          [Date.parse('2026-12-01T00:00:00Z'), 230_000],
          [Date.parse('2026-12-01T12:00:00Z'), 231_000],
        ]),
  };
  const repository = {
    lastInfoFetch: jest.fn().mockResolvedValue(overrides.lastFetch ?? null),
    saveInfo: jest.fn().mockResolvedValue(undefined),
    remember: jest.fn(),
    ranks: jest.fn().mockResolvedValue([]),
    signals: jest.fn(),
    saveRanks: jest.fn(),
    known: jest.fn(),
    degraded: jest.fn(),
    observed: jest.fn(),
    claim: jest.fn().mockResolvedValue(true),
    finish: jest.fn(),
    saveChart: jest.fn().mockResolvedValue(undefined),
    history: jest.fn().mockResolvedValue(overrides.history ?? []),
  };
  const tokens = {
    getVariants: jest
      .fn()
      .mockResolvedValue([
        { mint: NVDAX, symbol: 'NVDAx', tradable: true, liquidity: 10 },
      ]),
  };
  const service = new HoldersService(
    tokens as never,
    coingecko as never,
    repository as never,
  );
  return { service, coingecko, repository };
}

const stored = (date: string, holderCount: number): HolderDay => ({
  day: date,
  source: 'token_info',
  holderCount,
  top10Pct: 65,
  rank11to20Pct: 15,
  rank21to40Pct: 5,
  restPct: 15,
  sourceUpdatedAt: new Date(),
});

describe('HoldersService', () => {
  it('stores today, backfills the chart once, and reads from storage', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const { service, coingecko, repository } = build({
      history: [stored(today, 238_591)],
    });
    repository.observed.mockResolvedValue({ whaleNetFlowPct: 0.4 });
    const [activity, card] = await Promise.all([
      service.activity(STOCK),
      service.card(STOCK.id),
    ]);
    expect(card).toMatchObject({
      available: true,
      holderCount: 238591,
      flow: null,
      holders: [],
    });
    expect(coingecko.tokenHolders).toHaveBeenCalledTimes(1);
    expect(coingecko.coinIdByContract).toHaveBeenCalledWith('solana', NVDAX);
    expect(repository.saveInfo).toHaveBeenCalledWith(
      NVDAX,
      today,
      expect.objectContaining({ count: 238_591 }),
    );
    expect(coingecko.holdersChart.mock.calls).toEqual([
      [NVDAX, '30'],
      [NVDAX, 'max'],
    ]);
    // Two points on one day keep the later count.
    expect(repository.saveChart).toHaveBeenCalledWith(
      NVDAX,
      [{ day: '2026-12-01', count: 231_000 }],
      '30',
    );
    expect(activity).toMatchObject({
      available: true,
      mint: NVDAX,
      symbol: 'NVDAx',
      holderCount: 238_591,
      dataQuality: 'partial',
    });
    // Reviewed investor data is privileged: only an explicit grant adds it.
    expect(activity).not.toHaveProperty('investors');
    await expect(
      service.activity(STOCK, { investors: true }),
    ).resolves.toHaveProperty('investors', { whaleNetFlowPct: 0.4 });
  });

  it('uses the last verified mapping when the contract lookup fails without charging for a refresh', async () => {
    const { service, coingecko, repository } = build({
      history: [stored(new Date().toISOString().slice(0, 10), 22)],
    });
    coingecko.coinIdByContract.mockRejectedValueOnce(new Error('offline'));
    repository.known.mockResolvedValue({ mint: NVDAX, symbol: 'NVDAx' });
    await expect(service.activity(STOCK)).resolves.toMatchObject({
      dataQuality: 'stale',
      holderCount: 22,
    });
    expect(coingecko.tokenHolders).not.toHaveBeenCalled();
  });

  it('does not call CoinGecko again within the refresh window', async () => {
    const { service, coingecko } = build({
      lastFetch: new Date(Date.now() - INFO_REFRESH_MS / 2),
    });
    await service.refresh(NVDAX);
    expect(coingecko.tokenHolders).not.toHaveBeenCalled();
  });

  it('collects rankings without paying for counts or charts on an unviewed stock', async () => {
    const { service, coingecko, repository } = build({});
    const now = new Date('2026-12-11T20:00:00Z');
    coingecko.topHolders.mockResolvedValue({
      last_updated_at: now,
      holders: [{ rank: 1 }],
    });
    repository.ranks.mockResolvedValue([{ rank: 1 }]);
    await expect(service.collect(STOCK.id, +now)).resolves.toBe(true);
    expect(repository.signals).toHaveBeenCalledWith(NVDAX, '2026-12-11');
    expect(coingecko.tokenHolders).not.toHaveBeenCalled();
    expect(coingecko.holdersChart).not.toHaveBeenCalled();
  });

  it('still answers when the plan has no holders chart', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const { service } = build({
      chartError: new Error('CoinGecko returned 401'),
      history: [stored(today, 10)],
    });
    await expect(service.activity(STOCK)).resolves.toMatchObject({
      available: true,
      holderCount: 10,
    });
  });

  it('says so when CoinGecko lists no token or has no holder data', async () => {
    await expect(
      build({ coinId: null }).service.activity(STOCK),
    ).resolves.toMatchObject({ available: false });
    await expect(
      build({ info: null }).service.activity(STOCK),
    ).resolves.toMatchObject({
      available: false,
      reason: 'CoinGecko has no holder data for this token yet.',
    });
  });
});

describe('CoinGecko holder parsing', () => {
  it('reads Token Info holders and rejects malformed counts', () => {
    expect(
      parseTokenHolders({
        data: {
          attributes: {
            holders: {
              count: 71559,
              distribution_percentage: {
                top_10: '66.7327',
                '11_20': '9.1572',
                '21_40': '5.9248',
                rest: '18.1853',
              },
              last_updated: '2026-12-11T10:40:53Z',
            },
          },
        },
      }),
    ).toEqual({
      count: 71559,
      top10Pct: 66.7327,
      rank11to20Pct: 9.1572,
      rank21to40Pct: 5.9248,
      restPct: 18.1853,
      updatedAt: new Date('2026-12-11T10:40:53Z'),
    });
    expect(
      parseTokenHolders({ data: { attributes: { holders: null } } }),
    ).toBeNull();
    expect(
      parseTokenHolders({ data: { attributes: { holders: { count: -1 } } } }),
    ).toBeNull();
    expect(parseTokenHolders(null)).toBeNull();
  });

  it('reads chart points in seconds, milliseconds or ISO time, oldest first', () => {
    expect(
      parseHoldersChart({
        data: {
          attributes: {
            token_holders_list: [
              ['2026-12-02T00:00:00Z', 3],
              [1_764_547_200, 1],
              [1_764_633_600_000, 2],
              ['bad', 4],
              [1_764_547_200, 1.5],
            ],
          },
        },
      }),
    ).toEqual([
      [1_764_547_200_000, 1],
      [1_764_633_600_000, 2],
      [Date.parse('2026-12-02T00:00:00Z'), 3],
    ]);
    expect(parseHoldersChart({})).toEqual([]);
  });
});

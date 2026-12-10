jest.mock('../auth/privy-wallet-auth', () => ({ PrivyWalletAuth: class {} }));

import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { WrappedStats } from '../../types/wrapped';
import type { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import type { PortfolioService } from '../portfolio/portfolio.service';
import {
  FRIEND,
  JUPITER_AUTHORITY,
  POOL,
  USDC_MINT,
  WALLET,
} from '../test/wrapped.fixtures';
import type { WrappedRepository, WrappedRow } from './wrapped.repository';
import type {
  PersonaWriting,
  WrappedPersonaWriter,
} from './wrapped.persona-writer';
import type { WrappedPrices } from './wrapped.prices';
import type { ScanOptions, WrappedScanner } from './wrapped.scanner';
import type { StockTrade } from './wrapped.stats';
import {
  ADDRESS_LOOKUP_LIMIT_MESSAGE,
  hashLookupIp,
  LOOKUP_FAIL_COOLDOWN_MS,
  LOOKUP_IP_PEPPER,
  lookupLimitKey,
  WRAPPED_LOOKUP_OWNER,
} from './wrapped.address-limit';
import { yearStart } from './wrapped.stats';
import { WrappedLookupService } from './wrapped-lookup.service';
import {
  BUILD_DEADLINE_MS,
  BUILD_STALE_MS,
  feeTotals,
  MAX_ACTIVE_BUILDS,
  REBUILD_AFTER_MS,
  toRanks,
  toStatus,
  WrappedService,
} from './wrapped.service';

const YEAR = new Date().getUTCFullYear();
const AAPL = { assetId: 'aapl', ticker: 'AAPL', name: 'Apple' };

function row(overrides: Partial<WrappedRow> = {}): WrappedRow {
  return {
    id: 'abcdefghijkl',
    serial: 7,
    privyUserId: 'did:privy:1',
    wallet: WALLET,
    year: YEAR,
    status: 'ready',
    scanned: 12,
    total: 12,
    buildId: 'build-1',
    kind: 'stocks',
    stats: {
      kind: 'stocks',
      year: YEAR,
      trades: 1,
      buys: 1,
      sells: 0,
      stocks: 1,
      activeDays: 1,
      topStocks: [{ ...AAPL, trades: 1 }],
      weekendShare: 0,
      nightShare: 0,
      holdings: [],
      persona: 'diamond_hands',
      medianHoldDays: null,
      roundTrips: 0,
      partial: false,
    },
    private: { volumeUsd: 50, biggestTradeUsd: 50 },
    cryptoStats: null,
    cryptoPrivate: null,
    shareAmounts: false,
    allowFeaturing: false,
    name: 'Dave',
    username: 'dave',
    avatarUrl: 'https://pbs.twimg.com/p/abc_400x400.jpg',
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date(),
    deletedAt: null,
    ...overrides,
  };
}

function trade(overrides: Partial<StockTrade> = {}): StockTrade {
  return {
    signature: 'sig1',
    at: Date.parse(`${YEAR}-03-02T15:00:00Z`),
    mint: 'AAPLx',
    side: 'buy',
    usd: 50,
    txUsd: 50,
    quantity: 1,
    sol: null,
    stock: AAPL,
    ...overrides,
  };
}

function setup(
  options: { existing?: WrappedRow; x?: boolean; env?: never } = {},
) {
  const identity =
    options.x === false
      ? { userId: 'did:privy:1' }
      : {
          userId: 'did:privy:1',
          x: {
            subject: '42',
            username: 'dave',
            name: 'Dave',
            pictureUrl: 'https://pbs.twimg.com/p/abc_normal.jpg',
          },
        };
  const auth = {
    requireWallet: jest.fn().mockResolvedValue('did:privy:1'),
    requireWalletWithX: jest.fn().mockResolvedValue(identity),
    requireSession: jest.fn().mockResolvedValue(identity.userId),
  };
  const cards = {
    findActive: jest.fn().mockResolvedValue(options.existing),
    findActiveByWallet: jest.fn().mockResolvedValue(options.existing),
    // A new card has no views yet.
    insertBuilding: jest.fn((input: Partial<WrappedRow>) =>
      Promise.resolve(
        row({
          ...input,
          id: 'abcdefghijkl',
          status: 'building',
          scanned: 0,
          stats: null,
          private: null,
        }),
      ),
    ),
    restart: jest.fn((id: string) =>
      Promise.resolve(row({ id, status: 'building', scanned: 0 })),
    ),
    progress: jest.fn().mockResolvedValue(undefined),
    finish: jest
      .fn<Promise<void>, Parameters<WrappedRepository['finish']>>()
      .mockResolvedValue(undefined),
    updateChoices: jest.fn(
      (_id: string, _user: string, changes: Partial<WrappedRow>) =>
        Promise.resolve(row({ ...options.existing, ...changes })),
    ),
    deleteOwned: jest.fn().mockResolvedValue(true),
    beginAddressLookup: jest.fn().mockResolvedValue('ok'),
    pruneAddressLookups: jest.fn().mockResolvedValue(undefined),
    featured: jest.fn().mockResolvedValue([]),
    rankCounts: jest
      .fn()
      .mockResolvedValue({ above: 0, total: 1, topAbove: 0, topFans: 1 }),
  };
  const scanner = {
    scan: jest.fn(async (_wallet: string, options: ScanOptions) => {
      await options.onProgress?.(0, 1);
      return {
        trades: [trade()],
        cryptoTrades: [] as StockTrade[],
        partial: false,
        scanned: 1,
        fees: [],
      };
    }),
    // Balances off by default: open positions stay uncapped unless a test sets them.
    balances: jest
      .fn<Promise<Map<string, number>>, [string]>()
      .mockRejectedValue(new Error('no balances in this test')),
  };
  const portfolio = {
    getPortfolio: jest.fn().mockResolvedValue({
      positions: [{ ...AAPL, valueUsd: 80 }],
    }),
  };
  const prices = {
    solHistory: jest.fn().mockResolvedValue(undefined),
    current: jest.fn().mockResolvedValue(new Map()),
  };
  const personaWriter = {
    write: jest
      .fn<Promise<PersonaWriting | null>, [WrappedStats]>()
      .mockResolvedValue(null),
  };
  const service = new WrappedService(
    auth as unknown as PrivyWalletAuth,
    cards as unknown as WrappedRepository,
    scanner as unknown as WrappedScanner,
    portfolio as unknown as PortfolioService,
    prices as unknown as WrappedPrices,
    personaWriter as unknown as WrappedPersonaWriter,
    options.env,
  );
  const lookups = new WrappedLookupService(
    cards as unknown as WrappedRepository,
    service,
    options.env,
  );
  return {
    service,
    lookups,
    auth,
    cards,
    scanner,
    portfolio,
    prices,
    personaWriter,
  };
}

beforeAll(() => {
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});
afterAll(() => jest.restoreAllMocks());

describe('WrappedService.create', () => {
  it('starts a build in the background and stores the card when it finishes', async () => {
    const { service, auth, cards, scanner } = setup();
    const result = await service.create('Bearer t', {
      wallet: WALLET,
      timeZone: 'America/New_York',
    });
    expect(result).toEqual({ status: 'building', scanned: 0, total: null });
    expect(auth.requireWalletWithX).toHaveBeenCalledWith('Bearer t', WALLET);
    expect(auth.requireSession).not.toHaveBeenCalled();
    expect(cards.insertBuilding).toHaveBeenCalledWith(
      expect.objectContaining({
        privyUserId: 'did:privy:1',
        wallet: WALLET,
        year: YEAR,
        name: 'Dave',
        username: 'dave',
        avatarUrl: 'https://pbs.twimg.com/p/abc_400x400.jpg',
      }),
    );
    expect(cards.insertBuilding.mock.calls[0][0].id).toMatch(
      /^[A-Za-z0-9_-]{12}$/,
    );

    await service.drain();
    const [scanned, scanOptions] = scanner.scan.mock.calls[0];
    expect(scanned).toBe(WALLET);
    // The owner's local Jan 1: midnight in New York is 05:00 UTC.
    expect(scanOptions.since).toEqual(new Date(Date.UTC(YEAR, 0, 1, 5)));
    expect(cards.progress).toHaveBeenCalledWith('abcdefghijkl', 'build-1', {
      scanned: 0,
      total: 1,
    });
    const [id, buildId, finished] = cards.finish.mock.calls[0];
    expect(id).toBe('abcdefghijkl');
    expect(buildId).toBe('build-1');
    expect(finished).toMatchObject({
      status: 'ready',
      cryptoStats: null,
      cryptoPrivate: null,
      stats: {
        kind: 'stocks',
        trades: 1,
        // One trade is too few to call a style yet.
        persona: 'explorer',
        holdings: [{ ...AAPL, share: 1 }],
      },
      private: { volumeUsd: 50, biggestTradeUsd: 50 },
    });
  });

  it('makes a card without a name when no X account is linked', async () => {
    const { service, cards } = setup({ x: false });
    await service.create('Bearer t', { wallet: WALLET });
    expect(cards.insertBuilding).toHaveBeenCalledWith(
      expect.objectContaining({ name: null, username: null, avatarUrl: null }),
    );
  });

  it('marks a wallet with no stock or crypto trades empty', async () => {
    const { service, cards, scanner } = setup();
    scanner.scan.mockResolvedValueOnce({
      trades: [],
      cryptoTrades: [],
      partial: false,
      scanned: 40,
      fees: [],
    });
    await service.create('Bearer t', { wallet: WALLET });
    await service.drain();
    expect(cards.finish).toHaveBeenCalledWith('abcdefghijkl', 'build-1', {
      status: 'empty',
    });
  });

  it('keeps the last stats when a rebuild finds no trades on a card that had some', async () => {
    const existing = row({
      updatedAt: new Date(Date.now() - REBUILD_AFTER_MS - 1),
    });
    const { service, cards, scanner } = setup({ existing });
    scanner.scan.mockResolvedValueOnce({
      trades: [],
      cryptoTrades: [],
      partial: false,
      scanned: 40,
      fees: [],
    });
    await service.create('Bearer t', { wallet: WALLET });
    await service.drain();
    expect(cards.restart).toHaveBeenCalled();
    expect(cards.finish).toHaveBeenCalledWith('abcdefghijkl', 'build-1', {
      status: 'failed',
    });
  });

  it('leaves out trades from outside the owner’s local year', async () => {
    const { service, cards, scanner } = setup();
    scanner.scan.mockResolvedValueOnce({
      trades: [
        trade(),
        // Jan 1 03:00 UTC is still Dec 31 in New York.
        trade({ signature: 'early', at: Date.UTC(YEAR, 0, 1, 3) }),
      ],
      cryptoTrades: [],
      partial: false,
      scanned: 2,
      fees: [],
    });
    await service.create('Bearer t', {
      wallet: WALLET,
      timeZone: 'America/New_York',
    });
    await service.drain();
    expect(cards.finish.mock.calls[0][2]).toMatchObject({
      status: 'ready',
      stats: { trades: 1 },
    });
  });

  it('marks the build failed when the scan fails', async () => {
    const { service, cards, scanner } = setup();
    scanner.scan.mockRejectedValueOnce(new Error('rpc down'));
    await service.create('Bearer t', { wallet: WALLET });
    await service.drain();
    expect(cards.finish).toHaveBeenCalledWith('abcdefghijkl', 'build-1', {
      status: 'failed',
    });
  });

  it('still makes the card when current holdings cannot be read', async () => {
    const { service, cards, portfolio } = setup();
    portfolio.getPortfolio.mockRejectedValueOnce(new Error('busy'));
    await service.create('Bearer t', { wallet: WALLET });
    await service.drain();
    expect(cards.finish.mock.calls[0][2]).toMatchObject({
      status: 'ready',
      stats: { holdings: [] },
    });
  });

  it('runs one build per wallet at a time', async () => {
    const { service, cards, scanner } = setup();
    let release!: () => void;
    scanner.scan.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve({
              trades: [],
              cryptoTrades: [],
              partial: false,
              scanned: 0,
              fees: [],
            });
        }),
    );
    await service.create('Bearer t', { wallet: WALLET });
    cards.findActiveByWallet.mockResolvedValue(
      row({ status: 'building', scanned: 0, total: null }),
    );
    expect(await service.create('Bearer t', { wallet: WALLET })).toEqual({
      status: 'building',
      scanned: 0,
      total: null,
    });
    expect(cards.insertBuilding).toHaveBeenCalledTimes(1);
    expect(scanner.scan).toHaveBeenCalledTimes(1);
    release();
    await service.drain();
  });

  it('starts a new build when the card was deleted while its build ran', async () => {
    const { service, cards, scanner } = setup();
    cards.insertBuilding.mockImplementation((input: Partial<WrappedRow>) =>
      Promise.resolve(
        row({ ...input, status: 'building', stats: null, private: null }),
      ),
    );
    scanner.scan.mockImplementationOnce(() => new Promise(() => {}));
    await service.create('Bearer t', { wallet: WALLET });
    // Deleted: the wallet has no active card, but the old build is still running.
    cards.findActiveByWallet.mockResolvedValue(undefined);
    expect(await service.create('Bearer t', { wallet: WALLET })).toEqual({
      status: 'building',
      scanned: 0,
      total: null,
    });
    expect(cards.insertBuilding).toHaveBeenCalledTimes(2);
    expect(scanner.scan).toHaveBeenCalledTimes(2);
  });

  it('turns new builds away when the process is at capacity', async () => {
    const { service, cards, scanner } = setup();
    cards.insertBuilding.mockImplementation((input: Partial<WrappedRow>) =>
      Promise.resolve(row({ ...input, status: 'building' })),
    );
    scanner.scan.mockImplementation(() => new Promise(() => {}));
    const wallets = [FRIEND, POOL, JUPITER_AUTHORITY, USDC_MINT];
    expect(wallets).toHaveLength(MAX_ACTIVE_BUILDS);
    for (const wallet of wallets) await service.create('Bearer t', { wallet });
    await expect(
      service.create('Bearer t', { wallet: WALLET }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('holds capacity while concurrent builds are still writing their cards', async () => {
    const { service, cards, scanner } = setup();
    // Every write waits, so all five requests pass the check before any build starts.
    cards.insertBuilding.mockImplementation(
      (input: Partial<WrappedRow>) =>
        new Promise((resolve) =>
          setTimeout(() => resolve(row({ ...input, status: 'building' })), 5),
        ),
    );
    scanner.scan.mockImplementation(() => new Promise(() => {}));
    const results = await Promise.allSettled(
      [FRIEND, POOL, JUPITER_AUTHORITY, USDC_MINT, WALLET].map((wallet) =>
        service.create('Bearer t', { wallet }),
      ),
    );
    const refused = results.filter((result) => result.status === 'rejected');
    expect(refused).toHaveLength(1);
    expect(refused[0].reason).toBeInstanceOf(ServiceUnavailableException);
    expect(cards.insertBuilding).toHaveBeenCalledTimes(MAX_ACTIVE_BUILDS);
  });

  it('gives a reserved slot back when the card write fails', async () => {
    const { service, cards, scanner } = setup();
    scanner.scan.mockImplementation(() => new Promise(() => {}));
    cards.insertBuilding.mockRejectedValueOnce(new Error('db down'));
    await expect(
      service.create('Bearer t', { wallet: FRIEND }),
    ).rejects.toThrow('db down');
    cards.insertBuilding.mockImplementation((input: Partial<WrappedRow>) =>
      Promise.resolve(row({ ...input, status: 'building' })),
    );
    for (const wallet of [FRIEND, POOL, JUPITER_AUTHORITY, USDC_MINT])
      await expect(
        service.create('Bearer t', { wallet }),
      ).resolves.toMatchObject({ status: 'building' });
  });

  it('returns a fresh ready card instead of rescanning', async () => {
    const existing = row({ updatedAt: new Date(Date.now() - 60_000) });
    const { service, cards, scanner } = setup({ existing });
    const result = await service.create('Bearer t', { wallet: WALLET });
    expect(result).toMatchObject({
      status: 'ready',
      private: { volumeUsd: 50, biggestTradeUsd: 50 },
      shareAmounts: false,
    });
    expect(cards.restart).not.toHaveBeenCalled();
    expect(scanner.scan).not.toHaveBeenCalled();
  });

  it('rebuilds a ready card after six hours, keeping its id', async () => {
    const existing = row({
      updatedAt: new Date(Date.now() - REBUILD_AFTER_MS - 1000),
    });
    const { service, cards } = setup({ existing });
    expect(await service.create('Bearer t', { wallet: WALLET })).toEqual({
      status: 'building',
      scanned: 0,
      total: null,
    });
    expect(cards.restart).toHaveBeenCalledWith(
      'abcdefghijkl',
      existing.updatedAt,
      'did:privy:1',
      {
        name: 'Dave',
        username: 'dave',
        avatarUrl: 'https://pbs.twimg.com/p/abc_400x400.jpg',
      },
    );
    expect(cards.insertBuilding).not.toHaveBeenCalled();
    await service.drain();
  });

  it('restarts failed builds and builds stalled for five minutes', async () => {
    for (const existing of [
      row({ status: 'failed' }),
      row({
        status: 'building',
        updatedAt: new Date(Date.now() - BUILD_STALE_MS - 1000),
      }),
    ]) {
      const { service, cards } = setup({ existing });
      await service.create('Bearer t', { wallet: WALLET });
      expect(cards.restart).toHaveBeenCalledTimes(1);
      await service.drain();
    }
  });

  it('reports a live build elsewhere without starting another', async () => {
    const existing = row({ status: 'building', scanned: 300, total: 900 });
    const { service, cards } = setup({ existing });
    expect(await service.create('Bearer t', { wallet: WALLET })).toEqual({
      status: 'building',
      scanned: 300,
      total: 900,
    });
    expect(cards.restart).not.toHaveBeenCalled();
  });

  it('rebuilds right away for a wallet now linked to another account', async () => {
    const existing = row({ privyUserId: 'did:privy:old' });
    const { service, cards } = setup({ existing });
    await service.create('Bearer t', { wallet: WALLET });
    expect(cards.restart).toHaveBeenCalled();
    await service.drain();
  });

  it('returns the winner’s status when another replica starts first', async () => {
    const existing = row({ status: 'failed' });
    const { service, cards, scanner } = setup({ existing });
    cards.restart.mockResolvedValueOnce(undefined as never);
    cards.findActiveByWallet
      .mockResolvedValueOnce(existing)
      .mockResolvedValueOnce(row({ status: 'building', scanned: 0, total: 5 }));
    expect(await service.create('Bearer t', { wallet: WALLET })).toEqual({
      status: 'building',
      scanned: 0,
      total: 5,
    });
    expect(scanner.scan).not.toHaveBeenCalled();
  });

  it('rejects a missing or malformed wallet before checking the session', async () => {
    const { service, auth } = setup();
    await expect(service.create('Bearer t', {})).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      service.create('Bearer t', { wallet: 'not a wallet' }),
    ).rejects.toThrow('Invalid Solana wallet address');
    expect(auth.requireWalletWithX).not.toHaveBeenCalled();
  });

  it('refuses a wallet the user has not linked', async () => {
    const { service, auth, cards } = setup();
    auth.requireWalletWithX.mockRejectedValueOnce(
      new ForbiddenException('Wallet is not linked to this account'),
    );
    await expect(
      service.create('Bearer t', { wallet: WALLET }),
    ).rejects.toThrow(ForbiddenException);
    expect(cards.insertBuilding).not.toHaveBeenCalled();
  });

  it('falls back to UTC for an unknown time zone', async () => {
    const { service, cards, scanner } = setup();
    scanner.scan.mockResolvedValueOnce({
      trades: [trade({ at: Date.parse(`${YEAR}-03-07T03:00:00Z`) })], // Saturday in UTC
      cryptoTrades: [],
      partial: false,
      scanned: 1,
      fees: [],
    });
    await service.create('Bearer t', {
      wallet: WALLET,
      timeZone: 'Mars/Olympus',
    });
    await service.drain();
    const weekday = new Date(Date.UTC(YEAR, 2, 7)).getUTCDay();
    expect(cards.finish.mock.calls[0][2]).toMatchObject({
      stats: {
        weekendShare: weekday === 0 || weekday === 6 ? 1 : 0,
        nightShare: 1,
      },
    });
  });
});

describe('WrappedService reads', () => {
  it('shows the owner build progress, then the card with private amounts', async () => {
    const { service, auth, cards } = setup();
    cards.findActiveByWallet.mockResolvedValueOnce(
      row({ status: 'building', scanned: 100, total: 400 }),
    );
    expect(await service.mine('Bearer t', WALLET)).toEqual({
      status: 'building',
      scanned: 100,
      total: 400,
    });
    expect(auth.requireWallet).toHaveBeenCalledWith('Bearer t', WALLET);

    cards.findActiveByWallet.mockResolvedValueOnce(row());
    const ready = await service.mine('Bearer t', WALLET);
    expect(ready).toMatchObject({
      status: 'ready',
      private: { volumeUsd: 50, biggestTradeUsd: 50 },
      shareAmounts: false,
      wrapped: { id: 'abcdefghijkl', number: 7 },
    });
    expect(ready.status === 'ready' && ready.wrapped.amounts).toBeUndefined();

    cards.findActiveByWallet.mockResolvedValueOnce(undefined);
    expect(await service.mine('Bearer t', WALLET)).toEqual({ status: 'none' });
  });

  it('serves the public card without the account id, the full wallet or amounts', async () => {
    const { service } = setup({ existing: row() });
    const card = await service.get('abcdefghijkl');
    expect(card).toEqual({
      id: 'abcdefghijkl',
      number: 7,
      walletShort: `${WALLET.slice(0, 4)}…${WALLET.slice(-4)}`,
      name: 'Dave',
      username: 'dave',
      avatarUrl: 'https://pbs.twimg.com/p/abc_400x400.jpg',
      stats: row().stats,
      // One card is too few to rank against.
      ranks: { tradesTopPct: null, topAssetTopPct: null, topAssetFans: 1 },
      createdAt: '2026-12-01T00:00:00.000Z',
    });
    const json = JSON.stringify(card);
    expect(json).not.toContain('did:privy');
    expect(json).not.toContain(WALLET);
  });

  it('includes amounts on the public card only when the owner shares them', async () => {
    const { service } = setup({ existing: row({ shareAmounts: true }) });
    expect((await service.get('abcdefghijkl')).amounts).toEqual({
      volumeUsd: 50,
      biggestTradeUsd: 50,
    });
  });

  it('shares whole dollars and calendar days only, never exact cents or times', async () => {
    const { service } = setup({
      existing: row({
        shareAmounts: true,
        private: {
          volumeUsd: 1234.56,
          biggestTradeUsd: 987.65,
          plays: [
            {
              ...AAPL,
              play: 'best_call',
              boughtAt: '2026-03-04T14:22:31.000Z',
              soldAt: '2026-05-06T09:01:02.000Z',
              open: false,
              holdDays: 62.78,
              costUsd: 412.37,
              pnlUsd: 98.21,
              returnPct: 0.2382,
            },
          ],
        },
      }),
    });
    const amounts = (await service.get('abcdefghijkl')).amounts!;
    expect(amounts).toMatchObject({ volumeUsd: 1235, biggestTradeUsd: 988 });
    expect(amounts.plays![0]).toMatchObject({
      boughtAt: '2026-03-04T12:00:00.000Z',
      soldAt: '2026-05-06T12:00:00.000Z',
      costUsd: 412,
      pnlUsd: 98,
    });
    // The owner's own view keeps cents.
    const owner = await service.privateView('Bearer t', 'abcdefghijkl');
    expect(owner.private.biggestTradeUsd).toBe(987.65);
  });

  it('keeps serving the last stats while a card rebuilds', async () => {
    const { service } = setup({ existing: row({ status: 'building' }) });
    expect((await service.get('abcdefghijkl')).stats.trades).toBe(1);
  });

  it('404s unknown, malformed, empty and deleted cards', async () => {
    const { service, cards } = setup();
    await expect(service.get('abcdefghijkl')).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.get('../etc')).rejects.toThrow(NotFoundException);
    expect(cards.findActive).toHaveBeenCalledTimes(1);
    cards.findActive.mockResolvedValueOnce(
      row({ status: 'empty', stats: null, private: null }),
    );
    await expect(service.get('abcdefghijkl')).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('WrappedService.featured', () => {
  const crypto = {
    ...row().stats!,
    kind: 'crypto' as const,
    trades: 47,
  };

  it('shows each pick in the view it names, never the private amounts', async () => {
    const { service, cards } = setup();
    const card = row({
      kind: 'stocks',
      shareAmounts: true,
      cryptoStats: crypto,
      cryptoPrivate: { volumeUsd: 900, biggestTradeUsd: 300 },
    });
    cards.featured.mockResolvedValue([
      { section: 'featured', title: 'Up all night', kind: 'crypto', card },
    ]);
    const result = await service.featured('2026');
    expect(cards.featured).toHaveBeenCalledWith(2026);
    expect(result.year).toBe(2026);
    expect(result.features).toHaveLength(1);
    const [feature] = result.features;
    expect(feature).toMatchObject({
      section: 'featured',
      title: 'Up all night',
    });
    expect(feature.wrapped.stats.kind).toBe('crypto');
    expect(feature.wrapped.stats.trades).toBe(47);
    // Shared amounts follow the public rules: rounded, no exact figures leak.
    expect(feature.wrapped.amounts?.volumeUsd).toBe(900);
    expect(JSON.stringify(feature)).not.toContain('did:privy');
    expect(JSON.stringify(feature)).not.toContain(WALLET);
  });

  it('skips a pick whose card no longer has that view', async () => {
    const { service, cards } = setup();
    cards.featured.mockResolvedValue([
      { section: 'featured', title: null, kind: 'crypto', card: row() },
    ]);
    expect((await service.featured()).features).toEqual([]);
  });

  it('defaults to this year and rejects a bad one', async () => {
    const { service, cards } = setup();
    await service.featured();
    expect(cards.featured).toHaveBeenCalledWith(new Date().getUTCFullYear());
    await expect(service.featured('soon')).rejects.toThrow('year');
    await expect(service.featured('1999')).rejects.toThrow('year');
  });
});

describe('toStatus', () => {
  it('maps each state', () => {
    expect(toStatus(undefined)).toEqual({ status: 'none' });
    expect(toStatus(row({ status: 'empty', stats: null }))).toEqual({
      status: 'empty',
      year: YEAR,
    });
    expect(toStatus(row({ status: 'failed' }))).toEqual({ status: 'failed' });
    expect(
      toStatus(
        row({
          status: 'building',
          updatedAt: new Date(Date.now() - BUILD_STALE_MS - 1),
        }),
      ),
    ).toEqual({ status: 'failed' });
    expect(toStatus(row({ stats: null }))).toEqual({ status: 'failed' });
  });
});

describe('WrappedService owner actions', () => {
  const both = () =>
    row({
      cryptoStats: { ...row().stats!, kind: 'crypto', trades: 4, stocks: 2 },
      cryptoPrivate: { volumeUsd: 9, biggestTradeUsd: 5 },
    });

  it('turns sharing amounts on for the owner and returns their view', async () => {
    const { service, cards } = setup({ existing: row() });
    const result = await service.update('Bearer t', 'abcdefghijkl', {
      shareAmounts: true,
    });
    expect(cards.updateChoices).toHaveBeenCalledWith(
      'abcdefghijkl',
      'did:privy:1',
      { shareAmounts: true },
    );
    expect(result).toMatchObject({
      status: 'ready',
      shareAmounts: true,
      wrapped: { amounts: { volumeUsd: 50 } },
    });
  });

  it('switches the card to crypto for the owner, without an X account', async () => {
    const { service, cards } = setup({ existing: both(), x: false });
    const result = await service.update('Bearer t', 'abcdefghijkl', {
      kind: 'crypto',
    });
    expect(cards.updateChoices).toHaveBeenCalledWith(
      'abcdefghijkl',
      'did:privy:1',
      { kind: 'crypto' },
    );
    expect(result).toMatchObject({
      status: 'ready',
      wrapped: { stats: { kind: 'crypto', trades: 4 } },
      private: { volumeUsd: 9, biggestTradeUsd: 5 },
      choices: {
        stocks: { trades: 1, assets: 1 },
        crypto: { trades: 4, assets: 2 },
      },
    });
  });

  it('rejects a kind the wallet never traded, and bad values', async () => {
    const { service, cards } = setup({ existing: row() });
    await expect(
      service.update('Bearer t', 'abcdefghijkl', { kind: 'crypto' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.update('Bearer t', 'abcdefghijkl', { kind: 'bonds' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.update('Bearer t', 'abcdefghijkl', { shareAmounts: 'yes' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.update('Bearer t', 'abcdefghijkl', {}),
    ).rejects.toThrow(BadRequestException);
    expect(cards.updateChoices).not.toHaveBeenCalled();
  });

  it('404s a card the user does not own', async () => {
    const { service, cards } = setup({
      existing: both(),
    });
    cards.findActive.mockResolvedValueOnce(
      row({ privyUserId: 'did:privy:other' }),
    );
    await expect(
      service.update('Bearer t', 'abcdefghijkl', { kind: 'stocks' }),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.update('Bearer t', 'bad', { kind: 'stocks' }),
    ).rejects.toThrow(NotFoundException);
    expect(cards.updateChoices).not.toHaveBeenCalled();
  });

  it('deletes only the owner’s card', async () => {
    const { service, cards } = setup();
    expect(await service.remove('Bearer t', 'abcdefghijkl')).toEqual({
      ok: true,
    });
    expect(cards.deleteOwned).toHaveBeenCalledWith(
      'abcdefghijkl',
      'did:privy:1',
    );
    cards.deleteOwned.mockResolvedValueOnce(false);
    await expect(service.remove('Bearer t', 'abcdefghijkl')).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.remove('Bearer t', 'bad')).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('WrappedService stocks and crypto', () => {
  const BONK = { assetId: 'BonkMint', ticker: 'BONK', name: 'Bonk' };
  const bonkBuy = trade({ mint: 'BonkMint', stock: BONK, usd: 20, txUsd: 20 });

  it('stores both views and shows stocks first', async () => {
    const { service, cards, scanner } = setup();
    scanner.scan.mockResolvedValueOnce({
      trades: [trade()],
      cryptoTrades: [bonkBuy, { ...bonkBuy, signature: 'sig2' }],
      partial: false,
      scanned: 3,
      fees: [],
    });
    await service.create('Bearer t', { wallet: WALLET });
    await service.drain();
    expect(cards.finish.mock.calls[0][2]).toMatchObject({
      status: 'ready',
      stats: { kind: 'stocks', trades: 1 },
      cryptoStats: {
        kind: 'crypto',
        trades: 2,
        holdings: [],
        topStocks: [{ ...BONK, trades: 2 }],
      },
      cryptoPrivate: { volumeUsd: 40, biggestTradeUsd: 20 },
    });
  });

  it('stores the written persona for each view, and builds without one', async () => {
    const { service, cards, scanner, personaWriter } = setup();
    personaWriter.write.mockImplementation((stats: WrappedStats) =>
      Promise.resolve(
        stats.kind === 'crypto'
          ? {
              personaTitle: 'Weekend BONK Explorer',
              personaLine: 'You kept coming back to BONK.',
            }
          : null,
      ),
    );
    scanner.scan.mockResolvedValueOnce({
      trades: [trade()],
      cryptoTrades: [bonkBuy],
      partial: false,
      scanned: 2,
      fees: [],
    });
    await service.create('Bearer t', { wallet: WALLET });
    await service.drain();
    const finished = cards.finish.mock.calls[0][2] as {
      stats: WrappedStats;
      cryptoStats: WrappedStats;
    };
    expect(personaWriter.write).toHaveBeenCalledTimes(2);
    expect(finished.cryptoStats).toMatchObject({
      personaTitle: 'Weekend BONK Explorer',
      personaLine: 'You kept coming back to BONK.',
    });
    expect(finished.stats.personaTitle).toBeUndefined();
    expect(finished.stats.kind).toBe('stocks');
  });

  it('still finishes the card when the persona writer throws', async () => {
    const { service, cards, scanner, personaWriter } = setup();
    personaWriter.write.mockRejectedValue(new Error('model down'));
    scanner.scan.mockResolvedValueOnce({
      trades: [trade()],
      cryptoTrades: [],
      partial: false,
      scanned: 1,
      fees: [],
    });
    await service.create('Bearer t', { wallet: WALLET });
    await service.drain();
    expect(cards.finish.mock.calls[0][2]).toMatchObject({ status: 'ready' });
  });

  it('shows crypto when the wallet traded no stocks', async () => {
    const { service, cards, scanner, portfolio } = setup();
    scanner.scan.mockResolvedValueOnce({
      trades: [],
      cryptoTrades: [bonkBuy],
      partial: false,
      scanned: 1,
      fees: [],
    });
    await service.create('Bearer t', { wallet: WALLET });
    await service.drain();
    expect(cards.finish.mock.calls[0][2]).toMatchObject({
      status: 'ready',
      stats: null,
      private: null,
      cryptoStats: { kind: 'crypto', trades: 1 },
    });
    expect(portfolio.getPortfolio).not.toHaveBeenCalled();
  });

  it('leaves the kind to the repository, so a choice made mid-rebuild survives', async () => {
    const { service, cards, scanner } = setup({
      existing: row({
        kind: 'crypto',
        updatedAt: new Date(Date.now() - REBUILD_AFTER_MS - 1),
      }),
    });
    cards.restart.mockImplementationOnce((id: string) =>
      Promise.resolve(row({ id, kind: 'crypto', status: 'building' })),
    );
    scanner.scan.mockResolvedValueOnce({
      trades: [trade()],
      cryptoTrades: [bonkBuy],
      partial: false,
      scanned: 2,
      fees: [],
    });
    await service.create('Bearer t', { wallet: WALLET });
    await service.drain();
    const finished = cards.finish.mock.calls[0][2];
    expect(finished).toMatchObject({ status: 'ready' });
    expect(finished).not.toHaveProperty('kind');
  });

  it('reports choices, and falls back to the view that exists', () => {
    const cryptoOnly = row({
      kind: 'stocks',
      stats: null,
      private: null,
      cryptoStats: { ...row().stats!, kind: 'crypto', trades: 3, stocks: 2 },
      cryptoPrivate: { volumeUsd: null, biggestTradeUsd: null },
    });
    expect(toStatus(cryptoOnly)).toMatchObject({
      status: 'ready',
      wrapped: { stats: { kind: 'crypto', trades: 3 } },
      private: { volumeUsd: null },
      choices: { stocks: null, crypto: { trades: 3, assets: 2 } },
    });
    expect(toStatus(row())).toMatchObject({
      choices: { stocks: { trades: 1, assets: 1 }, crypto: null },
    });
  });
});

describe('WrappedService PnL pricing', () => {
  it('fetches SOL history only when a trade was paid in SOL, and prices what is still held', async () => {
    const { service, scanner, prices, cards } = setup();
    await service.create('Bearer t', { wallet: WALLET });
    await service.drain();
    expect(prices.solHistory).not.toHaveBeenCalled();
    expect(prices.current).toHaveBeenCalledWith('stocks', ['aapl']);

    scanner.scan.mockResolvedValueOnce({
      trades: [],
      cryptoTrades: [
        trade({
          usd: null,
          txUsd: null,
          sol: 0.5,
          quantity: 100,
          stock: { assetId: 'bonk', ticker: 'BONK', name: 'Bonk' },
        }),
      ],
      partial: false,
      scanned: 1,
      fees: [],
    });
    const at = (time: number) => (time > 0 ? 200 : null);
    prices.solHistory.mockResolvedValueOnce(at);
    prices.current.mockResolvedValueOnce(new Map([['bonk', 2]]));
    cards.findActiveByWallet.mockResolvedValue(undefined);
    await service.create('Bearer t', { wallet: FRIEND });
    await service.drain();
    expect(prices.solHistory).toHaveBeenCalledWith(
      Date.UTC(YEAR, 0, 1),
      expect.any(Number),
    );
    const finished = cards.finish.mock.calls[1][2] as unknown as {
      cryptoPrivate: { pnl: unknown };
    };
    // Bought 100 BONK for 0.5 SOL ($100); worth $200 now.
    expect(finished.cryptoPrivate.pnl).toMatchObject({
      costUsd: 100,
      unrealizedUsd: 100,
      totalUsd: 100,
      returnPct: 1,
      coverage: 1,
    });
  });
});

describe('ranks', () => {
  it('turns counts into top percentages, with minimum samples', () => {
    expect(
      toRanks({ above: 0, total: 100, topAbove: 4, topFans: 50 }, true),
    ).toEqual({
      tradesTopPct: 1,
      topAssetTopPct: 10,
      topAssetFans: 50,
    });
    expect(
      toRanks({ above: 41, total: 200, topAbove: 0, topFans: 9 }, true),
    ).toEqual({
      tradesTopPct: 21,
      topAssetTopPct: null,
      topAssetFans: 9,
    });
    expect(
      toRanks({ above: 0, total: 19, topAbove: 0, topFans: 0 }, false),
    ).toEqual({
      tradesTopPct: null,
      topAssetTopPct: null,
      topAssetFans: 0,
    });
  });

  it('adds a lookup to the population instead of reporting over 100%', () => {
    // 20 owner cards, all with more trades: the old formula was 105.
    expect(
      toRanks({ above: 20, total: 20, topAbove: 10, topFans: 10 }, true, true),
    ).toEqual({
      tradesTopPct: 100,
      topAssetTopPct: 100,
      topAssetFans: 10,
    });
    expect(
      toRanks({ above: 19, total: 20, topAbove: 9, topFans: 10 }, true),
    ).toEqual({
      tradesTopPct: 100,
      topAssetTopPct: 100,
      topAssetFans: 10,
    });
  });

  it('puts ranks on the owner’s status and caches them for a minute', async () => {
    const { service, cards } = setup({ existing: row() });
    cards.rankCounts.mockResolvedValue({
      above: 9,
      total: 100,
      topAbove: 0,
      topFans: 12,
    });
    const first = await service.mine('Bearer t', WALLET);
    expect(first).toMatchObject({
      status: 'ready',
      wrapped: {
        ranks: { tradesTopPct: 10, topAssetTopPct: 9, topAssetFans: 12 },
      },
    });
    expect(cards.rankCounts).toHaveBeenCalledWith({
      kind: 'stocks',
      year: YEAR,
      trades: 1,
      topAssetId: 'aapl',
      topAssetTrades: 1,
    });
    await service.get('abcdefghijkl');
    expect(cards.rankCounts).toHaveBeenCalledTimes(1);
  });

  it('serves the card without ranks when they cannot be counted', async () => {
    const { service, cards } = setup({ existing: row() });
    cards.rankCounts.mockRejectedValue(new Error('db down'));
    expect((await service.get('abcdefghijkl')).ranks).toBeUndefined();
  });
});

describe('WrappedService.privateView', () => {
  const both = () =>
    row({
      cryptoStats: { ...row().stats!, kind: 'crypto', trades: 4 },
      cryptoPrivate: { volumeUsd: 9, biggestTradeUsd: 5, pnl: null, plays: [] },
    });

  it('gives the owner the chosen view, or the kind they ask for, amounts included', async () => {
    const { service, auth } = setup({ existing: both(), x: false });
    expect(await service.privateView('Bearer t', 'abcdefghijkl')).toEqual({
      stats: row().stats,
      private: row().private,
    });
    expect(
      await service.privateView('Bearer t', 'abcdefghijkl', 'crypto'),
    ).toMatchObject({
      stats: { kind: 'crypto', trades: 4 },
      private: { volumeUsd: 9 },
    });
    expect(auth.requireSession).toHaveBeenCalledWith('Bearer t');
  });

  it('404s another user’s card, a missing view and bad ids; 400s a bad kind', async () => {
    const { service, auth } = setup({ existing: row() });
    await expect(
      service.privateView('Bearer t', 'abcdefghijkl', 'crypto'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.privateView('Bearer t', 'bad')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      service.privateView('Bearer t', 'abcdefghijkl', 'bonds'),
    ).rejects.toBeInstanceOf(BadRequestException);
    auth.requireSession.mockResolvedValue('did:privy:someone-else');
    await expect(
      service.privateView('Bearer t', 'abcdefghijkl'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('needs a session', async () => {
    const { service, auth } = setup({ existing: row() });
    auth.requireSession.mockRejectedValue(new ForbiddenException());
    await expect(
      service.privateView(undefined, 'abcdefghijkl'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('feeTotals', () => {
  it('adds the SOL, counts failed ones, and prices each fee at that day', () => {
    const day = (n: number) => Date.UTC(2026, 0, n);
    const totals = feeTotals(
      [
        { at: day(1), lamports: 5_000n, failed: false },
        { at: day(2), lamports: 105_000n, failed: true },
        { at: day(3), lamports: 890_000n, failed: false },
      ],
      (at) => (at === day(3) ? null : 100),
    );
    expect(totals.public).toEqual({ sol: 0.001, transactions: 3, failed: 1 });
    // 0.000005 × 100 + 0.000105 × 100; the third fee had no price.
    expect(totals.usd).toBe(0.01);
  });

  it('has no dollar figure without SOL history', () => {
    expect(
      feeTotals([{ at: 0, lamports: 5_000n, failed: false }], undefined).usd,
    ).toBeNull();
  });
});

describe('WrappedService balances and deadline', () => {
  it('values no more of an open position than the wallet holds today', async () => {
    const { service, cards, scanner, prices } = setup();
    const BONK = { assetId: 'BonkMint', ticker: 'BONK', name: 'Bonk' };
    scanner.scan.mockResolvedValueOnce({
      trades: [],
      // Bought 100 BONK for $20; half was sent away since.
      cryptoTrades: [
        trade({
          mint: 'BonkMint',
          stock: BONK,
          usd: 20,
          txUsd: 20,
          quantity: 100,
        }),
      ],
      partial: false,
      scanned: 1,
      fees: [],
    });
    scanner.balances.mockResolvedValueOnce(new Map([['BonkMint', 50]]));
    prices.current.mockResolvedValueOnce(new Map([['BonkMint', 1]]));
    await service.create('Bearer t', { wallet: WALLET });
    await service.drain();
    const finished = cards.finish.mock.calls[0][2] as unknown as {
      cryptoPrivate: { pnl: { unrealizedUsd: number } };
    };
    // 50 held × $1 − half the $20 cost.
    expect(finished.cryptoPrivate.pnl.unrealizedUsd).toBe(40);
  });

  it('fails a build that runs past its deadline', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      const { service, cards, prices, scanner } = setup();
      scanner.scan.mockResolvedValueOnce({
        trades: [trade({ usd: null, sol: 1 })],
        cryptoTrades: [],
        partial: false,
        scanned: 1,
        fees: [],
      });
      prices.solHistory.mockReturnValueOnce(new Promise(() => undefined));
      await service.create('Bearer t', { wallet: WALLET });
      await jest.advanceTimersByTimeAsync(BUILD_DEADLINE_MS + 1);
      await service.drain();
      expect(cards.finish).toHaveBeenCalledWith('abcdefghijkl', 'build-1', {
        status: 'failed',
      });
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('WrappedLookupService.lookup', () => {
  const ip = '203.0.113.8';

  it('rejects a malformed address without echoing it or counting it', async () => {
    const { lookups, cards, auth } = setup();
    const error = await lookups
      .lookup(ip, { wallet: 'not-a-wallet' })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as Error).message).toBe('Enter a Solana address.');
    expect((error as Error).message).not.toContain('not-a-wallet');
    expect(cards.beginAddressLookup).not.toHaveBeenCalled();
    expect(auth.requireWallet).not.toHaveBeenCalled();
    expect(auth.requireWalletWithX).not.toHaveBeenCalled();
  });

  it('accepts a real base58 public key and hashes the address bucket', async () => {
    const { lookups, cards, auth } = setup({ existing: undefined });
    const status = await lookups.lookup(ip, { wallet: `  ${WALLET}  ` });
    expect(status).toEqual({
      status: 'building',
      token: 'abcdefghijkl',
      scanned: 0,
      total: null,
    });
    expect(cards.beginAddressLookup).toHaveBeenCalledWith(
      expect.objectContaining({
        ipHash: hashLookupIp(lookupLimitKey(ip), LOOKUP_IP_PEPPER),
        wallet: WALLET,
        scan: true,
      }),
    );
    expect(cards.insertBuilding).toHaveBeenCalledWith(
      expect.objectContaining({
        privyUserId: WRAPPED_LOOKUP_OWNER,
        wallet: WALLET,
        name: null,
        username: null,
        avatarUrl: null,
      }),
    );
    expect(auth.requireWallet).not.toHaveBeenCalled();
    expect(auth.requireSession).not.toHaveBeenCalled();
  });

  it('does not serve an owner card or reveal that one exists', async () => {
    const existing = row({
      createdAt: new Date('2026-12-01T00:00:00Z'),
      private: {
        volumeUsd: 50.25,
        biggestTradeUsd: 50.25,
        feesUsd: 1.5,
      },
      shareAmounts: true,
    });
    const { lookups, cards, auth } = setup({ existing });
    const status = await lookups.lookup(ip, { wallet: WALLET });
    expect(cards.restart).not.toHaveBeenCalled();
    expect(cards.insertBuilding).toHaveBeenCalledWith(
      expect.objectContaining({ privyUserId: WRAPPED_LOOKUP_OWNER }),
    );
    expect(auth.requireWalletWithX).not.toHaveBeenCalled();
    expect(status).toMatchObject({ status: 'building', token: 'abcdefghijkl' });
    const body = JSON.stringify(status);
    expect(body).not.toContain('volumeUsd');
    expect(body).not.toContain('Dave');
    expect(body).not.toContain('2026-12-01');
    expect(body).not.toContain(WALLET);
    expect(status).not.toMatchObject({ status: 'ready' });
  });

  it('does not reuse a lookup card when the owner builds Wrapped', async () => {
    const lookupCard = row({
      id: 'lookupcard01',
      privyUserId: WRAPPED_LOOKUP_OWNER,
      name: null,
      username: null,
      avatarUrl: null,
      shareAmounts: false,
    });
    const { service, cards } = setup({ existing: lookupCard });
    await service.create('Bearer t', { wallet: WALLET });
    expect(cards.restart).not.toHaveBeenCalled();
    expect(cards.insertBuilding).toHaveBeenCalledWith(
      expect.objectContaining({ privyUserId: 'did:privy:1' }),
    );
    const shared = await service.get(lookupCard.id);
    expect(shared).not.toHaveProperty('name');
    expect(shared).not.toHaveProperty('username');
    expect(shared.id).toBe(lookupCard.id);
  });

  it('shares a lookup card that has no identity and no amounts', async () => {
    const existing = row({
      privyUserId: WRAPPED_LOOKUP_OWNER,
      shareAmounts: false,
      name: null,
      username: null,
      avatarUrl: null,
      updatedAt: new Date(),
    });
    const { lookups, cards } = setup({ existing });
    const status = await lookups.lookup(ip, { wallet: WALLET });
    expect(cards.restart).not.toHaveBeenCalled();
    expect(cards.beginAddressLookup).toHaveBeenCalledWith(
      expect.objectContaining({ scan: false }),
    );
    if (status.status !== 'ready') throw new Error('expected ready');
    expect(status.token).toBe(existing.id);
    expect(status.wrapped.shareId).toBe(existing.id);
    expect(status.wrapped.number).toBe(existing.serial);
    expect(JSON.stringify(status)).not.toContain('volumeUsd');
  });

  it('shares a lookup card’s other kind and refuses that for an owner card', async () => {
    const crypto = {
      ...row().stats!,
      kind: 'crypto' as const,
      trades: 4,
      stocks: 2,
    };
    const lookup = row({
      privyUserId: WRAPPED_LOOKUP_OWNER,
      name: null,
      username: null,
      avatarUrl: null,
      shareAmounts: false,
      cryptoStats: crypto,
      cryptoPrivate: { volumeUsd: 9.5, biggestTradeUsd: 9.5 },
    });
    const shared = setup({ existing: lookup });
    shared.cards.rankCounts.mockResolvedValue({
      above: 20,
      total: 20,
      topAbove: 10,
      topFans: 10,
    });
    const card = await shared.service.get(lookup.id, 'crypto');
    expect(card.stats).toMatchObject({ kind: 'crypto', trades: 4 });
    expect(card.ranks).toEqual({
      tradesTopPct: 100,
      topAssetTopPct: 100,
      topAssetFans: 10,
    });
    expect(card).not.toHaveProperty('name');
    expect(card).not.toHaveProperty('username');
    expect(card).not.toHaveProperty('avatarUrl');
    expect(card).not.toHaveProperty('amounts');
    expect(JSON.stringify(card)).not.toContain('volumeUsd');
    expect(JSON.stringify(card)).not.toContain(WALLET);

    const owner = row({
      cryptoStats: crypto,
      cryptoPrivate: { volumeUsd: 9.5, biggestTradeUsd: 9.5 },
    });
    const owned = setup({ existing: owner });
    await expect(owned.service.get(owner.id, 'crypto')).rejects.toThrow(
      NotFoundException,
    );
    const saved = await owned.service.get(owner.id);
    expect(saved.stats.kind).toBe('stocks');
    expect(saved.name).toBe('Dave');
    expect(saved).not.toHaveProperty('amounts');
  });

  it('refuses another address without scanning and without naming the cap', async () => {
    const { lookups, cards, scanner } = setup();
    cards.beginAddressLookup.mockResolvedValueOnce('limited');
    const error = await lookups
      .lookup(ip, { wallet: WALLET })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(429);
    expect((error as HttpException).getResponse()).toMatchObject({
      message: ADDRESS_LOOKUP_LIMIT_MESSAGE,
      error: 'ADDRESS_LOOKUP_LIMIT',
    });
    expect(ADDRESS_LOOKUP_LIMIT_MESSAGE).not.toMatch(/\b3\b/);
    expect(cards.insertBuilding).not.toHaveBeenCalled();
    expect(cards.restart).not.toHaveBeenCalled();
    expect(scanner.scan).not.toHaveBeenCalled();
  });

  it('does not claim a slot when the anonymous scan cap is full', async () => {
    const { lookups, service, cards, scanner } = setup({ existing: undefined });
    let release = () => {};
    scanner.scan.mockReturnValue(
      new Promise((resolve) => {
        release = () =>
          resolve({
            trades: [],
            cryptoTrades: [],
            partial: false,
            scanned: 0,
            fees: [],
          });
      }),
    );
    await lookups.lookup(ip, { wallet: WALLET });
    cards.beginAddressLookup.mockClear();
    const error = await lookups
      .lookup(ip, { wallet: FRIEND })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect(cards.beginAddressLookup).not.toHaveBeenCalled();
    release();
    await service.drain();
  });

  it('frees the scan slot after a build finishes and on a refused claim', async () => {
    const slots = (value: WrappedService) =>
      value as unknown as {
        lookupReserved: number;
        lookupInFlight: Map<string, Promise<void>>;
      };
    const { lookups, service, cards } = setup({ existing: undefined });
    expect((await lookups.lookup(ip, { wallet: WALLET })).status).toBe(
      'building',
    );
    await service.drain();
    expect(slots(service).lookupReserved).toBe(0);
    expect(slots(service).lookupInFlight.size).toBe(0);
    expect((await lookups.lookup(ip, { wallet: FRIEND })).status).toBe(
      'building',
    );
    await service.drain();
    expect(slots(service).lookupReserved).toBe(0);

    cards.beginAddressLookup.mockResolvedValueOnce('limited');
    await expect(lookups.lookup(ip, { wallet: POOL })).rejects.toBeInstanceOf(
      HttpException,
    );
    expect(slots(service).lookupReserved).toBe(0);
    cards.beginAddressLookup.mockResolvedValueOnce('busy');
    await expect(
      lookups.lookup(ip, { wallet: JUPITER_AUTHORITY }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(slots(service).lookupReserved).toBe(0);
    expect(slots(service).lookupInFlight.size).toBe(0);
  });

  it('does not restart a failed lookup until the cooldown has passed', async () => {
    const recent = row({
      privyUserId: WRAPPED_LOOKUP_OWNER,
      status: 'failed',
      name: null,
      username: null,
      avatarUrl: null,
      updatedAt: new Date(),
    });
    const { lookups, cards } = setup({ existing: recent });
    const status = await lookups.lookup(ip, { wallet: WALLET });
    expect(status).toMatchObject({ status: 'failed', token: recent.id });
    expect(cards.restart).not.toHaveBeenCalled();
    expect(cards.beginAddressLookup).toHaveBeenCalledWith(
      expect.objectContaining({ scan: false }),
    );

    cards.findActiveByWallet.mockResolvedValue(
      row({
        ...recent,
        updatedAt: new Date(Date.now() - LOOKUP_FAIL_COOLDOWN_MS - 1),
      }),
    );
    await lookups.lookup(ip, { wallet: WALLET });
    expect(cards.restart).toHaveBeenCalled();
  });

  it('reads a lookup card without claiming or scanning', async () => {
    const crypto = {
      ...row().stats!,
      kind: 'crypto' as const,
      trades: 4,
    };
    const existing = row({
      privyUserId: WRAPPED_LOOKUP_OWNER,
      name: null,
      username: null,
      avatarUrl: null,
      cryptoStats: crypto,
      cryptoPrivate: { volumeUsd: 9, biggestTradeUsd: 9 },
    });
    const { lookups, cards } = setup({ existing });
    const status = await lookups.readLookup(existing.id, 'crypto');
    expect(cards.beginAddressLookup).not.toHaveBeenCalled();
    expect(cards.restart).not.toHaveBeenCalled();
    expect(cards.updateChoices).not.toHaveBeenCalled();
    if (status.status !== 'ready') throw new Error('expected ready');
    expect(status.wrapped.stats.kind).toBe('crypto');
    expect(status.wrapped.stats.trades).toBe(4);
    expect(JSON.stringify(status)).not.toContain('volumeUsd');
    await expect(lookups.readLookup('not-an-id')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('hides an owner card from the read-only lookup route', async () => {
    const { lookups } = setup({ existing: row() });
    await expect(lookups.readLookup(row().id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('refuses lookups in production when the hash key is unset', async () => {
    const { lookups, cards } = setup({
      env: { DEPLOYMENT_ENV: 'production' } as never,
    });
    await expect(lookups.lookup(ip, { wallet: WALLET })).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(cards.beginAddressLookup).not.toHaveBeenCalled();
  });

  it('asks chain balances only and ignores the caller time zone', async () => {
    const { lookups, service, cards, portfolio, scanner } = setup({
      existing: undefined,
    });
    cards.insertBuilding.mockImplementation(
      (input: Partial<ReturnType<typeof row>>) =>
        Promise.resolve(
          row({
            ...input,
            id: 'abcdefghijkl',
            status: 'building',
            scanned: 0,
            stats: null,
            private: null,
            buildId: 'build-1',
          }),
        ),
    );
    await lookups.lookup(ip, {
      wallet: WALLET,
      timeZone: 'Pacific/Kiritimati',
    });
    await service.drain();
    expect(portfolio.getPortfolio).toHaveBeenCalledWith(WALLET, {
      chainBalancesOnly: true,
    });
    expect(scanner.scan).toHaveBeenCalledWith(
      WALLET,
      expect.objectContaining({
        since: new Date(yearStart(YEAR, 'UTC')),
      }),
    );
  });
});

jest.mock('../auth/privy-wallet-auth', () => ({ PrivyWalletAuth: class {} }));

import { NotFoundException } from '@nestjs/common';
import type { AppEnv } from '../config/env.schema';
import type { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import type { StockCatalogRepository } from '../tokens/stock-catalog.repository';
import {
  XApiBusyError,
  XApiNotFoundError,
  type XApiClient,
} from './x-api.client';
import type { XCardRepository, XCardRow } from './x-card.repository';
import { CARD_REUSE_MS, XCardService } from './x-card.service';
import type { XCardTagger } from './x-card.tagger';

const env = { X_CARD_POSTS: 30 } as AppEnv;

function row(overrides: Partial<XCardRow> = {}): XCardRow {
  return {
    id: 'abcdefghijkl',
    serial: 42,
    privyUserId: 'did:privy:1',
    xUserId: '42',
    xUsername: 'dave',
    xName: 'Dave',
    avatarUrl: 'https://pbs.twimg.com/a_400x400.jpg',
    label: 'Coffee-fuelled builder',
    picks: [
      {
        assetId: 'sbux',
        ticker: 'SBUX',
        name: 'Starbucks',
        theme: 'coffee runs',
        posts: 3,
      },
    ],
    postsRead: 30,
    source: 'posts',
    referredBy: null,
    postClicks: 0,
    shareClicks: 0,
    downloads: 0,
    linkCopies: 0,
    createdAt: new Date(),
    deletedAt: null,
    ...overrides,
  };
}

function setup(
  options: { linked?: boolean; tagger?: boolean; x?: boolean } = {},
) {
  const auth = {
    requireXAccount: jest.fn().mockResolvedValue(
      options.linked === false
        ? { userId: 'did:privy:1' }
        : {
            userId: 'did:privy:1',
            x: {
              subject: '42',
              username: 'dave',
              name: 'Dave',
              pictureUrl: 'https://pbs.twimg.com/p/abc_normal.jpg',
            },
          },
    ),
  };
  const cards = {
    findActive: jest.fn().mockResolvedValue(undefined),
    findActiveByXUser: jest.fn().mockResolvedValue(undefined),
    countSince: jest.fn().mockResolvedValue(0),
    replace: jest.fn((input: Partial<XCardRow>) =>
      Promise.resolve(row({ ...input, createdAt: new Date() })),
    ),
    deleteOwned: jest.fn().mockResolvedValue(true),
    recordAction: jest.fn().mockResolvedValue(true),
  };
  const credits = {
    record: jest.fn().mockResolvedValue(undefined),
    exhausted: jest.fn().mockResolvedValue(undefined),
  };
  const catalog = {
    listPage: jest.fn().mockResolvedValue({
      items: [
        { id: 'sbux', ticker: 'SBUX', name: 'Starbucks', category: 'stock' },
        { id: 'ttwo', ticker: 'TTWO', name: 'Take-Two', category: 'stock' },
        { id: 'spot', ticker: 'SPOT', name: 'Spotify', category: 'stock' },
        {
          id: 'nvda',
          ticker: 'NVDA',
          name: 'NVIDIA',
          category: 'stock',
          logo: 'https://l/nvda.png',
        },
      ],
      total: 2,
      isFresh: true,
    }),
  };
  const tagger = {
    available: options.tagger !== false,
    tag: jest.fn().mockResolvedValue({
      label: 'Coffee-fuelled builder',
      tags: [
        { post: 1, ticker: 'SBUX' },
        { post: 2, ticker: 'NVDA' },
        { post: 3, ticker: 'SBUX' },
      ],
      themes: [{ ticker: 'SBUX', theme: 'coffee runs' }],
    }),
  };
  const x = {
    profile: jest.fn().mockResolvedValue({
      id: '42',
      username: 'dave',
      name: 'Dave',
      description: 'building things',
      avatarUrl: 'https://pbs.twimg.com/a_400x400.jpg',
      protected: false,
    }),
    originalPosts: jest.fn().mockResolvedValue([
      { id: '1', text: 'coffee' },
      { id: '2', text: 'gpu' },
      { id: '3', text: 'more coffee' },
    ]),
  };
  const service = new XCardService(
    auth as unknown as PrivyWalletAuth,
    cards as unknown as XCardRepository,
    catalog as unknown as StockCatalogRepository,
    tagger as unknown as XCardTagger,
    credits as never,
    options.x === false ? null : (x as unknown as XApiClient),
    env,
  );
  return { service, auth, cards, catalog, tagger, x, credits };
}

describe('XCardService.create', () => {
  it('reads posts, ranks picks and stores the card', async () => {
    const { service, cards, x } = setup();
    const result = await service.create('Bearer t');
    expect(x.originalPosts).toHaveBeenCalledWith('42', 30);
    expect(result.status).toBe('ready');
    const stored = cards.replace.mock.calls[0][0];
    expect(stored).toMatchObject({
      privyUserId: 'did:privy:1',
      xUserId: '42',
      xUsername: 'dave',
      label: 'Coffee-fuelled builder',
      postsRead: 3,
    });
    expect(stored.id).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(stored.picks?.map((pick) => pick.ticker)).toEqual(['SBUX', 'NVDA']);
    if (result.status === 'ready') {
      expect(result.card).not.toHaveProperty('privyUserId');
      expect(result.card.number).toBe(42);
    }
  });

  it('asks to link X first', async () => {
    const { service, x } = setup({ linked: false });
    await expect(service.create('Bearer t')).resolves.toEqual({
      status: 'link_x',
    });
    expect(x.profile).not.toHaveBeenCalled();
  });

  it('is unavailable without an X token or a model', async () => {
    await expect(
      setup({ x: false }).service.create('Bearer t'),
    ).resolves.toEqual({ status: 'unavailable' });
    await expect(
      setup({ tagger: false }).service.create('Bearer t'),
    ).resolves.toEqual({ status: 'unavailable' });
  });

  it('reuses a recent card without reading X again', async () => {
    const { service, cards, x } = setup();
    cards.findActiveByXUser.mockResolvedValue(row());
    const result = await service.create('Bearer t');
    expect(result.status).toBe('ready');
    expect(x.profile).not.toHaveBeenCalled();
  });

  it('makes a new card once the old one is over 30 days old', async () => {
    const { service, cards, x } = setup();
    cards.findActiveByXUser.mockResolvedValue(
      row({ createdAt: new Date(Date.now() - CARD_REUSE_MS - 1000) }),
    );
    await service.create('Bearer t');
    expect(x.profile).toHaveBeenCalled();
  });

  it('limits each account to two new cards a day', async () => {
    const { service, x } = setup();
    await service.create('Bearer t');
    await service.create('Bearer t');
    await expect(service.create('Bearer t')).resolves.toEqual({
      status: 'busy',
    });
    expect(x.profile).toHaveBeenCalledTimes(2);
  });

  it('shares one X read between simultaneous requests', async () => {
    const { service, x } = setup();
    const [a, b] = await Promise.all([
      service.create('Bearer t'),
      service.create('Bearer t'),
    ]);
    expect(a).toEqual(b);
    expect(x.profile).toHaveBeenCalledTimes(1);
  });

  it('skips protected accounts without reading posts', async () => {
    const { service, x } = setup();
    x.profile.mockResolvedValue({
      id: '42',
      username: 'dave',
      name: 'Dave',
      description: '',
      protected: true,
    });
    await expect(service.create('Bearer t')).resolves.toEqual({
      status: 'no_posts',
    });
    expect(x.originalPosts).not.toHaveBeenCalled();
  });

  it('maps X errors to busy or no_posts', async () => {
    const busy = setup();
    busy.x.profile.mockRejectedValue(new XApiBusyError('402'));
    await expect(busy.service.create('Bearer t')).resolves.toEqual({
      status: 'busy',
    });
    const gone = setup();
    gone.x.profile.mockRejectedValue(new XApiNotFoundError('404'));
    await expect(gone.service.create('Bearer t')).resolves.toEqual({
      status: 'no_posts',
    });
  });

  it('reports no_match when nothing points to a listed stock', async () => {
    const { service, tagger, cards } = setup();
    tagger.tag.mockResolvedValue({ label: '', tags: [], themes: [] });
    await expect(service.create('Bearer t')).resolves.toEqual({
      status: 'no_match',
    });
    expect(cards.replace).not.toHaveBeenCalled();
  });

  it('drops an advice-sounding label', async () => {
    const { service, tagger, cards } = setup();
    tagger.tag.mockResolvedValue({
      label: 'Should buy NVDA',
      tags: [{ post: 1, ticker: 'SBUX' }],
      themes: [],
    });
    await service.create('Bearer t');
    expect(cards.replace.mock.calls[0][0].label).toBeNull();
  });
});

describe('XCardService.get and remove', () => {
  it('rejects malformed ids without a query', async () => {
    const { service, cards } = setup();
    await expect(service.get('../etc')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(cards.findActive).not.toHaveBeenCalled();
  });

  it("deletes only the owner's card", async () => {
    const { service, cards } = setup();
    await expect(service.remove('Bearer t', 'abcdefghijkl')).resolves.toEqual({
      ok: true,
    });
    expect(cards.deleteOwned).toHaveBeenCalledWith(
      'abcdefghijkl',
      'did:privy:1',
    );
    cards.deleteOwned.mockResolvedValue(false);
    await expect(
      service.remove('Bearer t', 'abcdefghijkl'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('XCardService credits, referrals and interests', () => {
  it('records X spend for the profile and each post read', async () => {
    const { service, credits } = setup();
    await service.create('Bearer t');
    expect(credits.record).toHaveBeenCalledWith(1, 0);
    expect(credits.record).toHaveBeenCalledWith(0, 3);
  });

  it('alerts when X is out of credits, but not on a rate limit', async () => {
    const broke = setup();
    broke.x.profile.mockRejectedValue(new XApiBusyError('402', 402));
    await expect(broke.service.create('Bearer t')).resolves.toEqual({
      status: 'busy',
    });
    expect(broke.credits.exhausted).toHaveBeenCalled();
    const limited = setup();
    limited.x.profile.mockRejectedValue(new XApiBusyError('429', 429));
    await limited.service.create('Bearer t');
    expect(limited.credits.exhausted).not.toHaveBeenCalled();
  });

  it('keeps an interests card when X is busy, and upgrades it when X answers', async () => {
    const busy = setup();
    busy.cards.findActiveByXUser.mockResolvedValue(
      row({ source: 'interests', postsRead: 0 }),
    );
    busy.x.profile.mockRejectedValue(new XApiBusyError('402', 402));
    const kept = await busy.service.create('Bearer t');
    expect(kept.status).toBe('ready');
    expect(busy.cards.replace).not.toHaveBeenCalled();

    const open = setup();
    open.cards.findActiveByXUser.mockResolvedValue(
      row({ source: 'interests', postsRead: 0 }),
    );
    await open.service.create('Bearer t');
    expect(open.cards.replace.mock.calls[0][0]).toMatchObject({
      source: 'posts',
    });
  });

  it('credits the card someone came from, but never their own', async () => {
    const { service, cards } = setup();
    cards.findActive.mockResolvedValue(
      row({ id: 'friendCard01', xUserId: '7' }),
    );
    await service.create('Bearer t', { ref: 'friendCard01' });
    expect(cards.replace.mock.calls[0][0].referredBy).toBe('friendCard01');

    const self = setup();
    self.cards.findActive.mockResolvedValue(
      row({ id: 'myOldCard001', xUserId: '42' }),
    );
    await self.service.create('Bearer t', { ref: 'myOldCard001' });
    expect(self.cards.replace.mock.calls[0][0].referredBy).toBeNull();

    const junk = setup();
    await junk.service.create('Bearer t', { ref: '../../x' });
    expect(junk.cards.findActive).not.toHaveBeenCalled();
  });

  it('makes a free interests card from the linked X identity without reading X', async () => {
    const { service, cards, x } = setup();
    const result = await service.createFromInterests('Bearer t', {
      interests: ['gaming', 'music', 'coffee'],
    });
    expect(result.status).toBe('ready');
    expect(x.profile).not.toHaveBeenCalled();
    const stored = cards.replace.mock.calls[0][0];
    expect(stored).toMatchObject({
      source: 'interests',
      postsRead: 0,
      xUsername: 'dave',
      avatarUrl: 'https://pbs.twimg.com/p/abc_400x400.jpg',
      label: 'Into gaming, music and coffee',
    });
    expect(
      stored.picks?.map((pick) => [pick.ticker, pick.theme, pick.posts]),
    ).toEqual([
      ['TTWO', 'picked gaming', 0],
      ['SPOT', 'picked music', 0],
      ['SBUX', 'picked coffee', 0],
    ]);
  });

  it('rejects anything but three different known interests', async () => {
    const { service } = setup();
    for (const interests of [
      ['gaming'],
      ['gaming', 'gaming', 'music'],
      ['gaming', 'music', 'golf'],
      'gaming',
    ]) {
      await expect(
        service.createFromInterests('Bearer t', { interests }),
      ).rejects.toThrow('Pick three interests.');
    }
  });

  it('keeps a recent posts card instead of swapping it for interests', async () => {
    const { service, cards } = setup();
    cards.findActiveByXUser.mockResolvedValue(row());
    const result = await service.createFromInterests('Bearer t', {
      interests: ['gaming', 'music', 'coffee'],
    });
    expect(result).toMatchObject({
      status: 'ready',
      card: { source: 'posts' },
    });
    expect(cards.replace).not.toHaveBeenCalled();
  });

  it('counts share clicks and rejects unknown actions', async () => {
    const { service, cards } = setup();
    await expect(
      service.recordAction('abcdefghijkl', { action: 'download' }),
    ).resolves.toEqual({ ok: true });
    expect(cards.recordAction).toHaveBeenCalledWith('abcdefghijkl', 'download');
    await expect(
      service.recordAction('abcdefghijkl', { action: 'like' }),
    ).rejects.toThrow('Unknown card action');
    cards.recordAction.mockResolvedValue(false);
    await expect(
      service.recordAction('abcdefghijkl', { action: 'post' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

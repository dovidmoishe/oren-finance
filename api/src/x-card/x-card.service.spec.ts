import { NotFoundException } from '@nestjs/common';
import type { AppEnv } from '../config/env.schema';
import type { StockCatalogRepository } from '../tokens/stock-catalog.repository';
import {
  XApiAuthError,
  XApiBusyError,
  XApiNotFoundError,
  type XApiClient,
} from './x-api.client';
import type { XCardRepository, XCardRow } from './x-card.repository';
import { OUTCOME_KEEP_MS, READ_KEEP_MS } from './x-card.read-memory';
import {
  CARDS_PER_USER_PER_DAY,
  INTEREST_CARDS_PER_USER_PER_DAY,
  XCardService,
  type XCardCaller,
} from './x-card.service';
import type { XCardTagger } from './x-card.tagger';
import { XCardWeigher } from './x-card.weigher';

const env = { X_CARD_POSTS: 30 } as AppEnv;

/** A signed-in caller with X linked, as the session guard provides it. */
const linked: XCardCaller = {
  userId: 'did:privy:1',
  xAccount: {
    subject: '42',
    username: 'dave',
    name: 'Dave',
    pictureUrl: 'https://pbs.twimg.com/p/abc_normal.jpg',
  },
};
const unlinked: XCardCaller = { userId: 'did:privy:1', xAccount: undefined };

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
    basket: null,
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

interface Owner {
  privyUserId: string;
  xUserId: string;
}
const sameOwner = (a: Owner) => (b: Owner) =>
  a.privyUserId === b.privyUserId || a.xUserId === b.xUserId;

function setup(options: { tagger?: boolean; x?: boolean } = {}) {
  // Stand-ins for the rows the daily limits are counted from (x_cards, x_api_reads).
  const made: (Owner & { source?: string })[] = [];
  const reads = new Map<number, Owner>();
  let nextRead = 1;
  const cards = {
    findLive: jest.fn().mockResolvedValue(undefined),
    findActiveByXUser: jest.fn().mockResolvedValue(undefined),
    replace: jest.fn((input: Partial<XCardRow>) => {
      made.push({
        privyUserId: input.privyUserId ?? '',
        xUserId: input.xUserId ?? '',
        source: input.source,
      });
      return Promise.resolve(row({ ...input, createdAt: new Date() }));
    }),
    countInterestCardsSince: jest.fn<Promise<number>, [Owner, Date]>((owner) =>
      Promise.resolve(
        made.filter(
          (card) => card.source === 'interests' && sameOwner(owner)(card),
        ).length,
      ),
    ),
    findXUserOf: jest.fn().mockResolvedValue('42'),
    deleteOwned: jest.fn().mockResolvedValue('42'),
    recordAction: jest.fn().mockResolvedValue(true),
  };
  const credits = {
    startRead: jest.fn(
      (owner: Owner, _profiles: number, _posts: number, limit: number) => {
        if ([...reads.values()].filter(sameOwner(owner)).length >= limit)
          return Promise.resolve({ refused: 'limit' });
        const readId = nextRead++;
        reads.set(readId, owner);
        return Promise.resolve({ readId });
      },
    ),
    extendRead: jest.fn((readId: number) =>
      Promise.resolve(reads.has(readId) ? { readId } : { refused: 'error' }),
    ),
    cancelRead: jest.fn((readId: number) => {
      reads.delete(readId);
      return Promise.resolve();
    }),
    record: jest.fn().mockResolvedValue(undefined),
    release: jest.fn().mockResolvedValue(undefined),
    exhausted: jest.fn().mockResolvedValue(undefined),
    authFailed: jest.fn().mockResolvedValue(undefined),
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
    cards as unknown as XCardRepository,
    catalog as unknown as StockCatalogRepository,
    tagger as unknown as XCardTagger,
    credits as never,
    options.x === false ? null : (x as unknown as XApiClient),
    env,
    // No model key: every card gets the equal split (x-card.weigher.spec covers the model).
    new XCardWeigher(null, env),
  );
  return { service, cards, catalog, tagger, x, credits };
}

describe('XCardService.create', () => {
  it('reads posts, ranks picks and stores the card', async () => {
    const { service, cards, x } = setup();
    const result = await service.create(linked);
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
    const { service, x } = setup();
    await expect(service.create(unlinked)).resolves.toEqual({
      status: 'link_x',
    });
    expect(x.profile).not.toHaveBeenCalled();
  });

  it('is unavailable without an X token or a model', async () => {
    await expect(setup({ x: false }).service.create(linked)).resolves.toEqual({
      status: 'unavailable',
    });
    await expect(
      setup({ tagger: false }).service.create(linked),
    ).resolves.toEqual({ status: 'unavailable' });
  });

  it('reuses a recent card without reading X again', async () => {
    const { service, cards, x } = setup();
    cards.findActiveByXUser.mockResolvedValue(row());
    const result = await service.create(linked);
    expect(result.status).toBe('ready');
    expect(x.profile).not.toHaveBeenCalled();
  });

  it('keeps a posts card for good, however old, without reading X', async () => {
    const { service, cards, x } = setup();
    const yearOld = row({
      id: 'oldCardId001',
      createdAt: new Date(Date.now() - 365 * 24 * 60 * 60_000),
    });
    cards.findActiveByXUser.mockResolvedValue(yearOld);
    await expect(service.create(linked)).resolves.toMatchObject({
      status: 'ready',
      card: { id: 'oldCardId001', source: 'posts' },
    });
    await expect(
      service.createFromInterests(linked, ['gaming', 'music', 'coffee']),
    ).resolves.toMatchObject({ card: { id: 'oldCardId001' } });
    expect(x.profile).not.toHaveBeenCalled();
    expect(cards.replace).not.toHaveBeenCalled();
  });

  it('limits each account to two new cards a day', async () => {
    const { service, x } = setup();
    await service.create(linked);
    await service.create(linked);
    await expect(service.create(linked)).resolves.toEqual({
      status: 'busy',
    });
    expect(x.profile).toHaveBeenCalledTimes(2);
  });

  it('shares one X read between simultaneous requests', async () => {
    const { service, x } = setup();
    const [a, b] = await Promise.all([
      service.create(linked),
      service.create(linked),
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
    await expect(service.create(linked)).resolves.toEqual({
      status: 'no_posts',
    });
    expect(x.originalPosts).not.toHaveBeenCalled();
  });

  it('maps X errors to busy or no_posts', async () => {
    const busy = setup();
    busy.x.profile.mockRejectedValue(new XApiBusyError('402'));
    await expect(busy.service.create(linked)).resolves.toEqual({
      status: 'busy',
    });
    const gone = setup();
    gone.x.profile.mockRejectedValue(new XApiNotFoundError('404'));
    await expect(gone.service.create(linked)).resolves.toEqual({
      status: 'no_posts',
    });
  });

  it('reports no_match when nothing points to a listed stock', async () => {
    const { service, tagger, cards } = setup();
    tagger.tag.mockResolvedValue({ label: '', tags: [], themes: [] });
    await expect(service.create(linked)).resolves.toEqual({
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
    await service.create(linked);
    expect(cards.replace.mock.calls[0][0].label).toBeNull();
  });
});

describe('XCardService.get and remove', () => {
  it('rejects malformed ids without a query', async () => {
    const { service, cards } = setup();
    await expect(service.get('../etc')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(cards.findLive).not.toHaveBeenCalled();
    await expect(service.remove(linked, '../etc')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(cards.findXUserOf).not.toHaveBeenCalled();
  });

  it("deletes only the owner's card, or the session's X account's card", async () => {
    const { service, cards } = setup();
    await expect(service.remove(linked, 'abcdefghijkl')).resolves.toEqual({
      ok: true,
    });
    // Ownership comes from the session: its user and its linked X account.
    expect(cards.deleteOwned).toHaveBeenCalledWith('abcdefghijkl', {
      privyUserId: 'did:privy:1',
      xUserId: '42',
    });
    await service.remove(unlinked, 'abcdefghijkl');
    expect(cards.deleteOwned).toHaveBeenLastCalledWith('abcdefghijkl', {
      privyUserId: 'did:privy:1',
      xUserId: undefined,
    });
    cards.deleteOwned.mockResolvedValue(undefined);
    await expect(service.remove(linked, 'abcdefghijkl')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('XCardService credits, referrals and interests', () => {
  it('records the profile and the posts only once X returned each', async () => {
    const { service, credits, x } = setup();
    await service.create(linked);
    // Each part replaces its estimate (1 profile, then X_CARD_POSTS posts).
    expect(credits.record.mock.calls).toEqual([
      [1, { profiles: 1, posts: 0 }, { profiles: 1, posts: 0 }],
      [1, { profiles: 0, posts: 3 }, { profiles: 0, posts: 30 }],
    ]);
    expect(credits.record.mock.invocationCallOrder[0]).toBeGreaterThan(
      x.profile.mock.invocationCallOrder[0],
    );
  });

  it('records no spend for reads X refused or never answered', async () => {
    for (const error of [
      new XApiAuthError(401),
      new XApiBusyError('402', 402),
      new XApiBusyError('X did not answer'),
    ]) {
      const { service, credits, x } = setup();
      x.profile.mockRejectedValue(error);
      await service.create(linked);
      expect(credits.record).not.toHaveBeenCalled();
    }
  });

  it('alerts when X is out of credits, but not on a rate limit', async () => {
    const broke = setup();
    broke.x.profile.mockRejectedValue(new XApiBusyError('402', 402));
    await expect(broke.service.create(linked)).resolves.toEqual({
      status: 'busy',
    });
    expect(broke.credits.exhausted).toHaveBeenCalled();
    const limited = setup();
    limited.x.profile.mockRejectedValue(new XApiBusyError('429', 429));
    await limited.service.create(linked);
    expect(limited.credits.exhausted).not.toHaveBeenCalled();
  });

  it('keeps an interests card when X is busy, and upgrades it when X answers', async () => {
    const busy = setup();
    busy.cards.findActiveByXUser.mockResolvedValue(
      row({ source: 'interests', postsRead: 0 }),
    );
    busy.x.profile.mockRejectedValue(new XApiBusyError('402', 402));
    const kept = await busy.service.create(linked);
    expect(kept.status).toBe('ready');
    expect(busy.cards.replace).not.toHaveBeenCalled();

    const open = setup();
    open.cards.findActiveByXUser.mockResolvedValue(
      row({ source: 'interests', postsRead: 0 }),
    );
    await open.service.create(linked);
    expect(open.cards.replace.mock.calls[0][0]).toMatchObject({
      source: 'posts',
    });
  });

  it('credits the card someone came from, but never their own', async () => {
    const { service, cards } = setup();
    cards.findLive.mockResolvedValue(
      row({ id: 'friendCard01', xUserId: '7', privyUserId: 'did:privy:7' }),
    );
    await service.create(linked, 'friendCard01');
    expect(cards.replace.mock.calls[0][0].referredBy).toBe('friendCard01');

    // A card the same Oren account made for another X account is still their own.
    const alt = setup();
    alt.cards.findLive.mockResolvedValue(
      row({ id: 'myAltCard001', xUserId: '7', privyUserId: 'did:privy:1' }),
    );
    await alt.service.createFromInterests(
      linked,
      ['gaming', 'music', 'coffee'],
      'myAltCard001',
    );
    expect(alt.cards.replace.mock.calls[0][0].referredBy).toBeNull();

    const self = setup();
    self.cards.findLive.mockResolvedValue(
      row({ id: 'myOldCard001', xUserId: '42' }),
    );
    await self.service.create(linked, 'myOldCard001');
    expect(self.cards.replace.mock.calls[0][0].referredBy).toBeNull();

    const junk = setup();
    await junk.service.create(linked, '../../x');
    expect(junk.cards.findLive).not.toHaveBeenCalled();
  });

  it('makes a free interests card from the linked X identity without reading X', async () => {
    const { service, cards, x } = setup();
    const result = await service.createFromInterests(linked, [
      'gaming',
      'music',
      'coffee',
    ]);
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
    ]) {
      await expect(
        service.createFromInterests(linked, interests),
      ).rejects.toThrow('Pick three interests.');
    }
  });

  it('keeps a recent posts card instead of swapping it for interests', async () => {
    const { service, cards } = setup();
    cards.findActiveByXUser.mockResolvedValue(row());
    const result = await service.createFromInterests(linked, [
      'gaming',
      'music',
      'coffee',
    ]);
    expect(result).toMatchObject({
      status: 'ready',
      card: { source: 'posts' },
    });
    expect(cards.replace).not.toHaveBeenCalled();
  });

  it('counts share clicks and rejects unknown actions', async () => {
    const { service, cards } = setup();
    await expect(
      service.recordAction('abcdefghijkl', 'download'),
    ).resolves.toEqual({ ok: true });
    expect(cards.recordAction).toHaveBeenCalledWith('abcdefghijkl', 'download');
    await expect(
      service.recordAction('../../x', 'post'),
    ).rejects.toBeInstanceOf(NotFoundException);
    cards.recordAction.mockResolvedValue(false);
    await expect(
      service.recordAction('abcdefghijkl', 'post'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('XCardService spend guards', () => {
  it('has no global daily cap: every account gets its own paid read', async () => {
    const { service, x } = setup();
    for (let i = 0; i < 60; i++) {
      const caller: XCardCaller = {
        userId: `did:privy:${i}`,
        xAccount: { subject: `x${i}`, username: `user${i}` },
      };
      expect((await service.create(caller)).status).toBe('ready');
    }
    expect(x.profile).toHaveBeenCalledTimes(60);
  });

  it('answers busy before paying when no stocks are listed', async () => {
    const { service, catalog, credits, x } = setup();
    catalog.listPage.mockResolvedValue({ items: [], total: 0, isFresh: true });
    await expect(service.create(linked)).resolves.toEqual({ status: 'busy' });
    expect(credits.record).not.toHaveBeenCalled();
    expect(x.profile).not.toHaveBeenCalled();
  });

  it('counts a posts attempt only once X answered the read', async () => {
    const { service, x } = setup();
    x.profile.mockRejectedValueOnce(new XApiBusyError('429', 429));
    x.profile.mockRejectedValueOnce(new XApiBusyError('500', 500));
    x.profile.mockRejectedValueOnce(new XApiBusyError('429', 429));
    for (let i = 0; i < 3; i++)
      await expect(service.create(linked)).resolves.toEqual({ status: 'busy' });
    expect((await service.create(linked)).status).toBe('ready');
    expect((await service.create(linked)).status).toBe('ready');
    await expect(service.create(linked)).resolves.toEqual({ status: 'busy' });
  });

  it('still makes the free interests card after the posts limit is used up', async () => {
    const { service, x } = setup();
    // Posts reads X never answered (it may have billed them): the first slot and
    // its one retry, then the second slot. The posts limit is spent.
    x.originalPosts.mockRejectedValue(new XApiBusyError('X did not answer'));
    for (let i = 0; i < 3; i++) await service.create(linked);
    await expect(service.create(linked)).resolves.toEqual({ status: 'busy' });
    expect(x.profile).toHaveBeenCalledTimes(1);
    expect(x.originalPosts).toHaveBeenCalledTimes(3);
    const result = await service.createFromInterests(linked, [
      'gaming',
      'music',
      'coffee',
    ]);
    expect(result).toMatchObject({
      status: 'ready',
      card: { source: 'interests' },
    });
  });

  it('does not let interests cards use up the posts limit', async () => {
    const { service, x } = setup();
    for (let i = 0; i < 3; i++)
      await service.createFromInterests(linked, ['gaming', 'music', 'coffee']);
    expect((await service.create(linked)).status).toBe('ready');
    expect(x.profile).toHaveBeenCalledTimes(1);
  });

  it('waits for a posts card being made instead of replacing it with interests', async () => {
    const { service, cards, x } = setup();
    const profile = deferred<unknown>();
    x.profile.mockReturnValue(profile.promise);
    const posts = service.create(linked);
    const interests = service.createFromInterests(linked, [
      'gaming',
      'music',
      'coffee',
    ]);
    // The posts card lands while the interests request is waiting.
    const stored = row({ id: 'postsCard001' });
    cards.findActiveByXUser.mockResolvedValue(stored);
    profile.resolve({
      id: '42',
      username: 'dave',
      name: 'Dave',
      description: 'building things',
      protected: false,
    });
    await expect(posts).resolves.toMatchObject({ status: 'ready' });
    await expect(interests).resolves.toMatchObject({
      status: 'ready',
      card: { id: 'postsCard001', source: 'posts' },
    });
    expect(cards.replace).toHaveBeenCalledTimes(1);
    expect(cards.replace.mock.calls[0][0]).toMatchObject({ source: 'posts' });
  });

  it('alerts the operator when X refuses the token', async () => {
    for (const status of [401, 403]) {
      const { service, x, credits } = setup();
      x.profile.mockRejectedValue(new XApiAuthError(status));
      await expect(service.create(linked)).resolves.toEqual({
        status: 'unavailable',
      });
      expect(credits.authFailed).toHaveBeenCalledWith(status);
    }
  });
});

describe('XCardService replaced cards', () => {
  it("answers an old link with the account's current card", async () => {
    const { service, cards } = setup();
    cards.findLive.mockResolvedValue(row({ id: 'newCardId001' }));
    await expect(service.get('oldCardId001')).resolves.toMatchObject({
      id: 'newCardId001',
    });
    expect(cards.findLive).toHaveBeenCalledWith('oldCardId001');
    cards.findLive.mockResolvedValue(undefined);
    await expect(service.get('oldCardId001')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it("credits the referrer's current card for a link to a replaced one", async () => {
    const { service, cards } = setup();
    cards.findLive.mockResolvedValue(
      row({ id: 'friendNew001', xUserId: '7', privyUserId: 'did:privy:7' }),
    );
    await service.create(linked, 'friendOld001');
    expect(cards.findLive).toHaveBeenCalledWith('friendOld001');
    expect(cards.replace.mock.calls[0][0].referredBy).toBe('friendNew001');
  });
});

describe('XCardService saved reads', () => {
  afterEach(() => jest.restoreAllMocks());

  /** Moves the clock forward by `ms` for the service's TTL checks. */
  function advance(ms: number) {
    const now = Date.now() + ms;
    jest.spyOn(Date, 'now').mockReturnValue(now);
  }

  it('retries a failed tagging from the kept posts without paying X again', async () => {
    const { service, tagger, x, credits } = setup();
    tagger.tag.mockResolvedValueOnce(null);
    await expect(service.create(linked)).resolves.toEqual({ status: 'busy' });
    expect((await service.create(linked)).status).toBe('ready');
    expect(x.profile).toHaveBeenCalledTimes(1);
    expect(x.originalPosts).toHaveBeenCalledTimes(1);
    expect(tagger.tag).toHaveBeenCalledTimes(2);
    expect(credits.record).toHaveBeenCalledTimes(2);
  });

  it('retries a failed save from the kept posts without paying X again', async () => {
    const { service, cards, x } = setup();
    cards.replace.mockRejectedValueOnce(new Error('db down'));
    await expect(service.create(linked)).rejects.toThrow('db down');
    expect((await service.create(linked)).status).toBe('ready');
    expect(x.profile).toHaveBeenCalledTimes(1);
  });

  it('does not count a retry from kept posts toward the daily posts limit', async () => {
    const { service, tagger, x } = setup();
    tagger.tag.mockResolvedValue(null);
    for (let i = 0; i < 5; i++)
      await expect(service.create(linked)).resolves.toEqual({ status: 'busy' });
    expect(x.profile).toHaveBeenCalledTimes(1);
  });

  it('reads X again once the kept posts are an hour old', async () => {
    const { service, tagger, x } = setup();
    tagger.tag.mockResolvedValueOnce(null);
    await service.create(linked);
    advance(READ_KEEP_MS + 1);
    expect((await service.create(linked)).status).toBe('ready');
    expect(x.profile).toHaveBeenCalledTimes(2);
  });

  it('repeats a no_match answer for a day without reading X or the model', async () => {
    const { service, tagger, x } = setup();
    tagger.tag.mockResolvedValue({ label: '', tags: [], themes: [] });
    await expect(service.create(linked)).resolves.toEqual({
      status: 'no_match',
    });
    await expect(service.create(linked)).resolves.toEqual({
      status: 'no_match',
    });
    expect(x.profile).toHaveBeenCalledTimes(1);
    expect(tagger.tag).toHaveBeenCalledTimes(1);
    advance(OUTCOME_KEEP_MS + 1);
    await service.create(linked);
    expect(x.profile).toHaveBeenCalledTimes(2);
  });

  it('repeats a no_posts answer without reading X', async () => {
    for (const read of ['protected', 'empty', 'missing'] as const) {
      const { service, x } = setup();
      if (read === 'missing')
        x.profile.mockRejectedValue(new XApiNotFoundError('404'));
      else
        x.profile.mockResolvedValue({
          id: '42',
          username: 'dave',
          name: 'Dave',
          description: '',
          protected: read === 'protected',
        });
      if (read === 'empty') x.originalPosts.mockResolvedValue([]);
      for (let i = 0; i < 2; i++)
        await expect(service.create(linked)).resolves.toEqual({
          status: 'no_posts',
        });
      expect(x.profile).toHaveBeenCalledTimes(1);
    }
  });

  it('forgets the kept read on delete, and a remake still counts toward the daily limit', async () => {
    const { service, tagger, x } = setup();
    tagger.tag.mockResolvedValue({ label: '', tags: [], themes: [] });
    await expect(service.create(linked)).resolves.toEqual({
      status: 'no_match',
    });
    // The user deletes their (interests) card: the remembered answer goes with it.
    await service.remove(linked, 'abcdefghijkl');
    await expect(service.create(linked)).resolves.toEqual({
      status: 'no_match',
    });
    expect(x.profile).toHaveBeenCalledTimes(2);
    await service.remove(linked, 'abcdefghijkl');
    // Two paid reads today: the third remake waits for tomorrow.
    await expect(service.create(linked)).resolves.toEqual({ status: 'busy' });
    expect(x.profile).toHaveBeenCalledTimes(2);
  });

  it('remakes a deleted posts card from a fresh read', async () => {
    const { service, cards, x } = setup();
    expect((await service.create(linked)).status).toBe('ready');
    await service.remove(linked, 'abcdefghijkl');
    expect(cards.deleteOwned).toHaveBeenCalledTimes(1);
    expect((await service.create(linked)).status).toBe('ready');
    expect(x.profile).toHaveBeenCalledTimes(2);
    expect(cards.replace).toHaveBeenCalledTimes(2);
  });
});

describe('XCardService review fixes', () => {
  const timeout = () => new XApiBusyError('X did not answer');

  it('counts a read X never answered against the daily limit before calling X', async () => {
    const { service, x } = setup();
    x.profile.mockRejectedValue(timeout());
    for (let i = 0; i < 2; i++)
      await expect(service.create(linked)).resolves.toEqual({ status: 'busy' });
    await expect(service.create(linked)).resolves.toEqual({ status: 'busy' });
    expect(x.profile).toHaveBeenCalledTimes(2);
  });

  it('hands the daily slot back when X refuses without billing', async () => {
    const { service, x } = setup();
    for (const error of [
      new XApiAuthError(401),
      new XApiBusyError('402', 402),
      new XApiBusyError('503', 503),
    ])
      x.profile.mockRejectedValueOnce(error);
    for (let i = 0; i < 3; i++) await service.create(linked);
    expect((await service.create(linked)).status).toBe('ready');
  });

  it('keeps a paid profile when the posts read fails, and retries only the posts on the same read', async () => {
    const { service, x, credits } = setup();
    x.originalPosts.mockRejectedValueOnce(timeout());
    await expect(service.create(linked)).resolves.toEqual({ status: 'busy' });
    // X may have billed the timed-out posts: their estimate stays on the read.
    expect(credits.release).not.toHaveBeenCalled();
    expect((await service.create(linked)).status).toBe('ready');
    expect(x.profile).toHaveBeenCalledTimes(1);
    expect(x.originalPosts).toHaveBeenCalledTimes(2);
    // The retry adds the posts' estimate to the profile's read instead of a new slot.
    expect(credits.startRead).toHaveBeenCalledTimes(1);
    expect(credits.extendRead).toHaveBeenCalledWith(1, 0, 30);
    expect(credits.record.mock.calls).toEqual([
      [1, { profiles: 1, posts: 0 }, { profiles: 1, posts: 0 }],
      [1, { profiles: 0, posts: 3 }, { profiles: 0, posts: 30 }],
    ]);
  });

  it('settles a protected account from the kept read without a second profile read', async () => {
    const { service, x } = setup();
    x.profile.mockResolvedValue({
      id: '42',
      username: 'dave',
      name: 'Dave',
      description: '',
      protected: true,
    });
    await service.create(linked);
    await service.create(linked);
    expect(x.profile).toHaveBeenCalledTimes(1);
  });

  it('waits for a card being made before deleting, so the new card is the one deleted', async () => {
    const { service, cards, x, tagger } = setup();
    tagger.tag.mockResolvedValue({ label: '', tags: [], themes: [] });
    const profile = deferred<unknown>();
    x.profile.mockReturnValueOnce(profile.promise);
    const making = service.create(linked);
    const removing = service.remove(linked, 'abcdefghijkl');
    await Promise.resolve();
    expect(cards.deleteOwned).not.toHaveBeenCalled();
    profile.resolve({
      id: '42',
      username: 'dave',
      name: 'Dave',
      description: 'building things',
      protected: false,
    });
    await expect(making).resolves.toEqual({ status: 'no_match' });
    await expect(removing).resolves.toEqual({ ok: true });
    expect(x.originalPosts.mock.invocationCallOrder[0]).toBeLessThan(
      cards.deleteOwned.mock.invocationCallOrder[0],
    );
    // The delete ran after the build, so the remembered no_match is gone too.
    await service.create(linked);
    expect(x.profile).toHaveBeenCalledTimes(2);
  });

  it('returns an existing posts card even when cards are switched off', async () => {
    for (const options of [{ x: false }, { tagger: false }]) {
      const { service, cards } = setup(options);
      cards.findActiveByXUser.mockResolvedValue(row());
      await expect(service.create(linked)).resolves.toMatchObject({
        status: 'ready',
        card: { source: 'posts' },
      });
      await expect(service.create(unlinked)).resolves.toEqual({
        status: 'unavailable',
      });
    }
  });

  it('keeps an interests card when cards are switched off', async () => {
    const { service, cards } = setup({ x: false });
    cards.findActiveByXUser.mockResolvedValue(
      row({ source: 'interests', postsRead: 0 }),
    );
    await expect(service.create(linked)).resolves.toMatchObject({
      status: 'ready',
      card: { source: 'interests' },
    });
    expect(cards.replace).not.toHaveBeenCalled();
  });
});

describe('XCardService launch review fixes', () => {
  const failedTagging = () => {
    const setupResult = setup();
    setupResult.tagger.tag.mockResolvedValue(null);
    return setupResult;
  };

  it('calls the model at most twice per kept read, then answers busy for the day', async () => {
    const { service, tagger, x } = failedTagging();
    for (let i = 0; i < 5; i++)
      await expect(service.create(linked)).resolves.toEqual({ status: 'busy' });
    expect(tagger.tag).toHaveBeenCalledTimes(2);
    expect(x.profile).toHaveBeenCalledTimes(1);
    expect(x.originalPosts).toHaveBeenCalledTimes(1);
  });

  it('keeps the interests card once the model has failed on the read', async () => {
    const { service, cards, tagger } = failedTagging();
    cards.findActiveByXUser.mockResolvedValue(
      row({ source: 'interests', postsRead: 0 }),
    );
    for (let i = 0; i < 3; i++)
      await expect(service.create(linked)).resolves.toMatchObject({
        status: 'ready',
        card: { source: 'interests' },
      });
    expect(tagger.tag).toHaveBeenCalledTimes(2);
  });

  it('answers busy without calling X when the daily spend cap or check refuses the read', async () => {
    for (const refused of ['cap', 'error', 'limit']) {
      const { service, credits, cards, x } = setup();
      credits.startRead.mockResolvedValueOnce({ refused });
      await expect(service.create(linked)).resolves.toEqual({ status: 'busy' });
      expect(x.profile).not.toHaveBeenCalled();
      expect(cards.replace).not.toHaveBeenCalled();
    }
  });

  it('prices the read and counts the daily limit per account before calling X', async () => {
    const { service, credits, x } = setup();
    await service.create(linked);
    expect(credits.startRead).toHaveBeenCalledWith(
      { privyUserId: 'did:privy:1', xUserId: '42' },
      1,
      30,
      CARDS_PER_USER_PER_DAY,
    );
    expect(credits.startRead.mock.invocationCallOrder[0]).toBeLessThan(
      x.profile.mock.invocationCallOrder[0],
    );
  });

  it('reads the daily limits from stored rows, so a new instance (a deploy) keeps them', async () => {
    const first = setup();
    await first.service.create(linked);
    await first.service.create(linked);
    // A fresh service over the same rows: the reads already made still count.
    const second = setup();
    second.credits.startRead.mockImplementation(first.credits.startRead);
    await expect(second.service.create(linked)).resolves.toEqual({
      status: 'busy',
    });
    expect(second.x.profile).not.toHaveBeenCalled();
  });

  it('limits interests cards per account per UTC day from stored rows, deleted ones included', async () => {
    const { service, cards } = setup();
    cards.countInterestCardsSince.mockResolvedValue(
      INTEREST_CARDS_PER_USER_PER_DAY,
    );
    await expect(
      service.createFromInterests(linked, ['gaming', 'music', 'coffee']),
    ).resolves.toEqual({ status: 'busy' });
    expect(cards.replace).not.toHaveBeenCalled();
    const [owner, since] = cards.countInterestCardsSince.mock.calls[0];
    expect(owner).toEqual({ privyUserId: 'did:privy:1', xUserId: '42' });
    expect(since.toISOString()).toMatch(/T00:00:00\.000Z$/);
  });

  it('allows ten interests cards a day, then answers busy', async () => {
    const { service, cards } = setup();
    for (let i = 0; i < INTEREST_CARDS_PER_USER_PER_DAY; i++)
      expect(
        (
          await service.createFromInterests(linked, [
            'gaming',
            'music',
            'coffee',
          ])
        ).status,
      ).toBe('ready');
    await expect(
      service.createFromInterests(linked, ['gaming', 'music', 'coffee']),
    ).resolves.toEqual({ status: 'busy' });
    expect(cards.replace).toHaveBeenCalledTimes(
      INTEREST_CARDS_PER_USER_PER_DAY,
    );
  });
});

describe('XCardService basket plan', () => {
  it('stores a basket split with each new card and shows it on the card', async () => {
    const { service, cards } = setup();
    const result = await service.create(linked);
    if (result.status !== 'ready') throw new Error(result.status);
    const stored = cards.replace.mock.calls[0][0].basket;
    // Without a model key the weigher falls back to an equal split.
    expect(stored?.source).toBe('equal');
    expect(stored?.weights.map((weight) => weight.assetId)).toEqual(
      result.card.picks.map((pick) => pick.assetId),
    );
    expect(result.card.basket).toEqual(stored);
  });

  it('reads an older card without a stored plan as an equal split', async () => {
    const { service, cards } = setup();
    cards.findLive.mockResolvedValue(row({ basket: null }));
    const card = await service.get('abcdefghijkl');
    expect(card.basket).toEqual({
      source: 'equal',
      weights: [{ assetId: 'sbux', weightPercent: 100 }],
    });
  });
});

describe('XCardService spend estimates and retries', () => {
  const timeout = () => new XApiBusyError('X did not answer');
  const noPosts = { profiles: 0, posts: 30 };

  it('calls the model at most twice per kept read when storing the card fails after it', async () => {
    const { service, cards, tagger, x } = setup();
    cards.replace.mockRejectedValue(new Error('db down'));
    await expect(service.create(linked)).rejects.toThrow('db down');
    await expect(service.create(linked)).rejects.toThrow('db down');
    for (let i = 0; i < 3; i++)
      await expect(service.create(linked)).resolves.toEqual({ status: 'busy' });
    expect(tagger.tag).toHaveBeenCalledTimes(2);
    expect(x.originalPosts).toHaveBeenCalledTimes(1);
  });

  it('counts the model call before it is made, so a failure after it still counts', async () => {
    const { service, cards, tagger } = setup();
    cards.replace.mockRejectedValueOnce(new Error('db down'));
    tagger.tag.mockResolvedValueOnce({
      label: 'Coffee-fuelled builder',
      tags: [{ post: 1, ticker: 'SBUX' }],
      themes: [],
    });
    tagger.tag.mockResolvedValueOnce(null);
    await expect(service.create(linked)).rejects.toThrow('db down');
    // The second (last) call fails: busy for the day, no third call.
    await expect(service.create(linked)).resolves.toEqual({ status: 'busy' });
    await expect(service.create(linked)).resolves.toEqual({ status: 'busy' });
    expect(tagger.tag).toHaveBeenCalledTimes(2);
  });

  it('keeps the estimate of a profile read X may have billed, and gives back the posts never asked for', async () => {
    const { service, x, credits } = setup();
    x.profile.mockRejectedValueOnce(timeout());
    await service.create(linked);
    expect(credits.cancelRead).not.toHaveBeenCalled();
    expect(credits.release).toHaveBeenCalledWith(1, noPosts);
    expect(credits.record).not.toHaveBeenCalled();
  });

  it('hands a read back whole when X refused its first call without billing', async () => {
    const { service, x, credits } = setup();
    x.profile.mockRejectedValueOnce(new XApiBusyError('429', 429));
    await service.create(linked);
    expect(credits.cancelRead).toHaveBeenCalledWith(1);
    expect(credits.release).not.toHaveBeenCalled();
  });

  it('takes the posts estimate off a paid profile when X refused the posts without billing', async () => {
    const { service, x, credits } = setup();
    x.originalPosts.mockRejectedValueOnce(new XApiBusyError('429', 429));
    await service.create(linked);
    expect(credits.cancelRead).not.toHaveBeenCalled();
    expect(credits.release).toHaveBeenCalledWith(1, noPosts);
  });

  it('takes the posts estimate off a protected account', async () => {
    const { service, x, credits } = setup();
    x.profile.mockResolvedValue({
      id: '42',
      username: 'dave',
      name: 'Dave',
      description: 'secret',
      protected: true,
    });
    await expect(service.create(linked)).resolves.toEqual({
      status: 'no_posts',
    });
    expect(credits.release).toHaveBeenCalledWith(1, noPosts);
    expect(x.originalPosts).not.toHaveBeenCalled();
  });

  it('retries the posts on the paid profile read once, then takes a new daily slot', async () => {
    const { service, x, credits } = setup();
    x.originalPosts.mockRejectedValueOnce(timeout());
    x.originalPosts.mockRejectedValueOnce(timeout());
    await service.create(linked);
    await service.create(linked);
    expect(credits.startRead).toHaveBeenCalledTimes(1);
    expect(credits.extendRead).toHaveBeenCalledTimes(1);
    expect((await service.create(linked)).status).toBe('ready');
    expect(credits.startRead).toHaveBeenCalledTimes(2);
    expect(credits.startRead.mock.calls[1][1]).toBe(0);
    expect(x.profile).toHaveBeenCalledTimes(1);
  });

  it('lets the paid profile read be retried again when X refused the retry without billing', async () => {
    const { service, x, credits } = setup();
    x.originalPosts.mockRejectedValueOnce(timeout());
    x.originalPosts.mockRejectedValueOnce(new XApiBusyError('429', 429));
    await service.create(linked);
    await service.create(linked);
    expect(credits.release).toHaveBeenLastCalledWith(1, noPosts);
    expect((await service.create(linked)).status).toBe('ready');
    expect(credits.startRead).toHaveBeenCalledTimes(1);
    expect(credits.extendRead).toHaveBeenCalledTimes(2);
  });

  it("starts today's own read when the paid profile's read is from before midnight", async () => {
    const { service, x, credits } = setup();
    x.originalPosts.mockRejectedValueOnce(timeout());
    await service.create(linked);
    credits.extendRead.mockResolvedValueOnce({ refused: 'missing' });
    expect((await service.create(linked)).status).toBe('ready');
    expect(credits.startRead).toHaveBeenCalledTimes(2);
    // The kept profile is reused, so only the posts are priced on the new read.
    expect(credits.startRead.mock.calls[1][1]).toBe(0);
    expect(x.profile).toHaveBeenCalledTimes(1);
  });

  it('answers busy without calling X when the cap refuses a retry on the paid read', async () => {
    const { service, x, credits } = setup();
    x.originalPosts.mockRejectedValueOnce(timeout());
    await service.create(linked);
    credits.extendRead.mockResolvedValueOnce({ refused: 'cap' });
    await expect(service.create(linked)).resolves.toEqual({ status: 'busy' });
    expect(x.originalPosts).toHaveBeenCalledTimes(1);
  });
});

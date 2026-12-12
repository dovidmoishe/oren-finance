import { BadRequestException, Logger, NotFoundException } from '@nestjs/common';
import type { ClientIdentity } from '../abuse/client-identity';
import type {
  ClientLimitAction,
  ClientLimiter,
  ClientLimitResult,
  ClientLimitTicket,
} from '../abuse/client-limiter';
import type { AppEnv } from '../config/env.schema';
import type { StockCatalogRepository } from '../tokens/stock-catalog.repository';
import {
  XApiAuthError,
  XApiBusyError,
  XApiNotFoundError,
  type XApiClient,
  type XProfile,
} from './x-api.client';
import type { XCreditMonitor } from './x-card.credits';
import { XCardReader } from './x-card.reader';
import {
  accountKey,
  handleKey,
  OUTCOME_KEEP_MS,
  READ_KEEP_MS,
} from './x-card.read-memory';
import {
  XCardOptedOutError,
  type XCardRepository,
  type XCardRow,
} from './x-card.repository';
import {
  CARD_REFRESH_DAYS,
  XCardService,
  type XCardRequester,
} from './x-card.service';
import type { XCardTagger } from './x-card.tagger';
import { XCardWeigher } from './x-card.weigher';

const env = { X_CARD_POSTS: 30 } as AppEnv;
const DAY_MS = 24 * 60 * 60_000;

const phone: ClientIdentity = {
  network: 'net-1',
  device: 'dev-1',
  fingerprint: 'fp-1',
  agent: 'agent-1',
};
const laptop: ClientIdentity = {
  network: 'net-2',
  device: 'dev-2',
  agent: 'agent-2',
};
/** An anonymous visitor: no session, just the request's client identity. */
const visitor: XCardRequester = { client: phone };
const signedIn: XCardRequester = { userId: 'did:privy:1', client: phone };

function row(overrides: Partial<XCardRow> = {}): XCardRow {
  return {
    id: 'abcdefghijkl',
    serial: 42,
    createdBy: null,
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

const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);

function profile(overrides: Partial<XProfile> = {}): XProfile {
  return {
    id: '42',
    username: 'dave',
    name: 'Dave',
    description: 'building things',
    avatarUrl: 'https://pbs.twimg.com/a_400x400.jpg',
    protected: false,
    ...overrides,
  };
}

/**
 * The client limiter as the card sees it: a per-action count per device (or network)
 * that refuses past `limit`, and gives hits back on `release`.
 */
class FakeLimiter {
  readonly limits: Record<ClientLimitAction, number> = {
    'x-card-read': 3,
    'x-card-interests': 10,
    'x-card-optout': 5,
  };
  private readonly hits = new Map<number, string>();
  private next = 1;
  readonly take = jest.fn(
    (
      action: ClientLimitAction,
      identity: ClientIdentity,
    ): Promise<ClientLimitResult> => {
      const key = `${action}:${identity.device ?? identity.network}`;
      if (this.count(key) >= this.limits[action])
        return Promise.resolve({ ok: false, retryAfterSeconds: 3600 });
      const id = this.next++;
      this.hits.set(id, key);
      return Promise.resolve({ ok: true, ticket: { action, ids: [id] } });
    },
  );
  readonly release = jest.fn((ticket: ClientLimitTicket) => {
    for (const id of ticket.ids) this.hits.delete(id);
    return Promise.resolve();
  });

  /** Hits still charged for `action`, all clients together. */
  charged(action: ClientLimitAction = 'x-card-read'): number {
    return [...this.hits.values()].filter((key) => key.startsWith(`${action}:`))
      .length;
  }

  private count(key: string): number {
    return [...this.hits.values()].filter((hit) => hit === key).length;
  }
}

function setup(options: { tagger?: boolean; x?: boolean } = {}) {
  const reads = new Set<number>();
  let nextRead = 1;
  /**
   * Opted-out usernames (lowercased) and X accounts. Writes for them throw, as the
   * repository's do. An opt-out records account 42, as if it deleted its posts card.
   */
  const optedOut = new Set<string>();
  const optedOutAccounts = new Set<string>();
  const isOut = (username?: string, xUserId?: string | null) =>
    (username !== undefined && optedOut.has(username.toLowerCase())) ||
    (xUserId != null && optedOutAccounts.has(xUserId));
  const refuseOptedOut = (username?: string, xUserId?: string | null) => {
    if (isOut(username, xUserId)) throw new XCardOptedOutError();
  };
  const cards = {
    isOptedOut: jest.fn((username: string, xUserId?: string) =>
      Promise.resolve(isOut(username, xUserId)),
    ),
    optOut: jest.fn((username: string) => {
      optedOut.add(username.toLowerCase());
      optedOutAccounts.add('42');
      return Promise.resolve({ cards: 2, xUserIds: ['42'] });
    }),
    findLive: jest.fn().mockResolvedValue(undefined),
    findActiveByUsername: jest
      .fn<Promise<XCardRow | undefined>, [string]>()
      .mockResolvedValue(undefined),
    findActiveByXUser: jest
      .fn<Promise<XCardRow | undefined>, [string]>()
      .mockResolvedValue(undefined),
    replace: jest.fn(async (input: Partial<XCardRow>) => {
      await Promise.resolve();
      refuseOptedOut(input.xUsername, input.xUserId);
      return row({ ...input, source: 'posts', createdAt: new Date() });
    }),
    rename: jest.fn(
      async (
        xUserId: string,
        identity: Partial<XCardRow>,
      ): Promise<XCardRow> => {
        await Promise.resolve();
        refuseOptedOut(identity.xUsername, xUserId);
        return row({ xUserId, ...identity });
      },
    ),
    insertInterests: jest.fn(async (input: Partial<XCardRow>) => {
      await Promise.resolve();
      refuseOptedOut(input.xUsername);
      return Promise.resolve(
        row({
          ...input,
          source: 'interests',
          xUserId: null,
          referredBy: null,
          createdAt: new Date(),
        }),
      );
    }),
    recordAction: jest.fn().mockResolvedValue(true),
  };
  const credits = {
    startRead: jest.fn(() => {
      const readId = nextRead++;
      reads.add(readId);
      return Promise.resolve<{ readId: number } | { refused: string }>({
        readId,
      });
    }),
    extendRead: jest.fn((readId: number) =>
      Promise.resolve<{ readId: number } | { refused: string }>(
        reads.has(readId) ? { readId } : { refused: 'error' },
      ),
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
      total: 4,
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
    profileByUsername: jest
      .fn<Promise<XProfile>, [string]>()
      .mockResolvedValue(profile()),
    originalPosts: jest.fn().mockResolvedValue([
      { id: '1', text: 'coffee' },
      { id: '2', text: 'gpu' },
      { id: '3', text: 'more coffee' },
    ]),
  };
  const limiter = new FakeLimiter();
  const reader = new XCardReader(
    credits as unknown as XCreditMonitor,
    limiter as unknown as ClientLimiter,
    options.x === false ? null : (x as unknown as XApiClient),
    env,
  );
  const service = new XCardService(
    cards as unknown as XCardRepository,
    catalog as unknown as StockCatalogRepository,
    tagger as unknown as XCardTagger,
    reader,
    // No model key: every card gets the equal split (x-card.weigher.spec covers the model).
    new XCardWeigher(null, env),
    limiter as unknown as ClientLimiter,
  );
  return { service, cards, catalog, tagger, x, credits, limiter, reader };
}

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('XCardService.create from a typed username', () => {
  it('reads the posts of the typed account, ranks picks and stores the card', async () => {
    const { service, cards, x, limiter } = setup();
    x.profileByUsername.mockResolvedValue(profile({ username: 'Dave' }));
    const result = await service.create(visitor, 'dave');
    expect(x.profileByUsername).toHaveBeenCalledWith('dave');
    expect(x.originalPosts).toHaveBeenCalledWith('42', 30);
    expect(result.status).toBe('ready');
    const stored = cards.replace.mock.calls[0][0];
    expect(stored).toMatchObject({
      createdBy: null,
      xUserId: '42',
      // The display form X returns, not what was typed.
      xUsername: 'Dave',
      label: 'Coffee-fuelled builder',
      postsRead: 3,
    });
    expect(stored.id).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(stored.picks?.map((pick) => pick.ticker)).toEqual(['SBUX', 'NVDA']);
    if (result.status === 'ready') {
      expect(result.card).not.toHaveProperty('createdBy');
      expect(result.card.number).toBe(42);
    }
    expect(limiter.take).toHaveBeenCalledWith('x-card-read', phone);
    expect(limiter.charged()).toBe(1);
  });

  it('records the signed-in maker, and never requires a session', async () => {
    const { service, cards } = setup();
    await service.create(signedIn, 'dave');
    expect(cards.replace.mock.calls[0][0].createdBy).toBe('did:privy:1');
  });

  it('accepts @names and x.com or twitter.com links, and looks the handle up as typed', async () => {
    for (const typed of [
      '@Dave',
      'https://x.com/Dave/status/1?s=20',
      'mobile.twitter.com/Dave',
    ]) {
      const { service, cards, x } = setup();
      await service.create(visitor, typed);
      expect(cards.findActiveByUsername).toHaveBeenCalledWith('Dave');
      expect(x.profileByUsername).toHaveBeenCalledWith('Dave');
    }
  });

  it('refuses anything that is not an X username with a 400, before any lookup', async () => {
    const { service, cards, x, limiter } = setup();
    for (const typed of [
      '',
      'dave smith',
      'https://example.com/dave',
      'a'.repeat(16),
    ]) {
      await expect(service.create(visitor, typed)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      await expect(
        service.createFromInterests(visitor, typed, ['ai', 'music', 'coffee']),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(cards.findActiveByUsername).not.toHaveBeenCalled();
    expect(x.profileByUsername).not.toHaveBeenCalled();
    expect(limiter.take).not.toHaveBeenCalled();
  });

  it("returns the handle's fresh card without reading X or charging the client", async () => {
    const { service, cards, x, credits, limiter } = setup();
    cards.findActiveByUsername.mockResolvedValue(
      row({ id: 'cachedCard01', createdAt: daysAgo(CARD_REFRESH_DAYS - 1) }),
    );
    await expect(service.create(visitor, 'DAVE')).resolves.toMatchObject({
      status: 'ready',
      card: { id: 'cachedCard01' },
    });
    expect(x.profileByUsername).not.toHaveBeenCalled();
    expect(credits.startRead).not.toHaveBeenCalled();
    expect(limiter.take).not.toHaveBeenCalled();
    expect(cards.replace).not.toHaveBeenCalled();
  });

  it('returns a fresh card even when cards are switched off', async () => {
    for (const options of [{ x: false }, { tagger: false }]) {
      const { service, cards } = setup(options);
      cards.findActiveByUsername.mockResolvedValue(row());
      await expect(service.create(visitor, 'dave')).resolves.toMatchObject({
        status: 'ready',
        card: { source: 'posts' },
      });
      cards.findActiveByUsername.mockResolvedValue(undefined);
      await expect(service.create(visitor, 'dave')).resolves.toEqual({
        status: 'unavailable',
      });
    }
  });

  it(`refreshes a card older than ${CARD_REFRESH_DAYS} days from a new read`, async () => {
    const { service, cards, x, limiter } = setup();
    const old = row({
      id: 'oldCardId001',
      createdAt: daysAgo(CARD_REFRESH_DAYS + 1),
    });
    cards.findActiveByUsername.mockResolvedValue(old);
    cards.findActiveByXUser.mockResolvedValue(old);
    const result = await service.create(visitor, 'dave');
    expect(result.status).toBe('ready');
    expect(x.originalPosts).toHaveBeenCalledTimes(1);
    expect(cards.replace).toHaveBeenCalledTimes(1);
    expect(cards.rename).not.toHaveBeenCalled();
    expect(limiter.charged()).toBe(1);
  });

  it('keeps showing an old card when X cannot be read now', async () => {
    const stale = () =>
      row({ id: 'oldCardId001', createdAt: daysAgo(CARD_REFRESH_DAYS + 5) });

    const busy = setup();
    busy.cards.findActiveByUsername.mockResolvedValue(stale());
    busy.x.profileByUsername.mockRejectedValue(new XApiBusyError('429', 429));
    await expect(busy.service.create(visitor, 'dave')).resolves.toMatchObject({
      status: 'ready',
      card: { id: 'oldCardId001' },
    });

    const limited = setup();
    limited.limiter.limits['x-card-read'] = 0;
    limited.cards.findActiveByUsername.mockResolvedValue(stale());
    await expect(
      limited.service.create(visitor, 'dave'),
    ).resolves.toMatchObject({ status: 'ready', card: { id: 'oldCardId001' } });

    const off = setup({ x: false });
    off.cards.findActiveByUsername.mockResolvedValue(stale());
    await expect(off.service.create(visitor, 'dave')).resolves.toMatchObject({
      status: 'ready',
      card: { id: 'oldCardId001' },
    });
  });

  it("finds a renamed handle's fresh card by its X account and shows the new handle", async () => {
    const { service, cards, x, credits, limiter } = setup();
    x.profileByUsername.mockResolvedValue(
      profile({ username: 'NewDave', name: 'New Dave' }),
    );
    cards.findActiveByXUser.mockResolvedValue(
      row({ id: 'renamedCard1', xUsername: 'dave', createdAt: daysAgo(3) }),
    );
    const result = await service.create(visitor, 'newdave');
    expect(result).toMatchObject({
      status: 'ready',
      card: { username: 'NewDave', name: 'New Dave' },
    });
    expect(cards.findActiveByXUser).toHaveBeenCalledWith('42');
    expect(cards.rename).toHaveBeenCalledWith('42', {
      xUsername: 'NewDave',
      xName: 'New Dave',
      avatarUrl: 'https://pbs.twimg.com/a_400x400.jpg',
    });
    // Only the profile was paid for; the posts estimate is taken off.
    expect(x.originalPosts).not.toHaveBeenCalled();
    expect(cards.replace).not.toHaveBeenCalled();
    expect(credits.release).toHaveBeenCalledWith(1, { profiles: 0, posts: 30 });
    expect(limiter.charged()).toBe(1);
  });

  it('does not rewrite a found card whose X details are unchanged', async () => {
    const { service, cards } = setup();
    cards.findActiveByXUser.mockResolvedValue(row({ createdAt: daysAgo(1) }));
    await expect(service.create(visitor, 'dave')).resolves.toMatchObject({
      status: 'ready',
    });
    expect(cards.rename).not.toHaveBeenCalled();
  });

  it('answers not_found for a handle X does not know, and repeats it for a day without paying', async () => {
    const { service, x, limiter } = setup();
    x.profileByUsername.mockRejectedValue(new XApiNotFoundError('missing'));
    await expect(service.create(visitor, 'ghost')).resolves.toEqual({
      status: 'not_found',
    });
    await expect(service.create(visitor, 'GHOST')).resolves.toEqual({
      status: 'not_found',
    });
    expect(x.profileByUsername).toHaveBeenCalledTimes(1);
    // A lookup X answered (and may have billed) stays charged; the repeat is free.
    expect(limiter.take).toHaveBeenCalledTimes(1);
    expect(limiter.charged()).toBe(1);
  });

  it('answers limited when this client has made too many new cards, without paying X', async () => {
    const { service, x, credits, limiter } = setup();
    limiter.limits['x-card-read'] = 0;
    await expect(service.create(visitor, 'dave')).resolves.toEqual({
      status: 'limited',
      retryAfterSeconds: 3600,
    });
    expect(credits.startRead).not.toHaveBeenCalled();
    expect(x.profileByUsername).not.toHaveBeenCalled();
  });

  it('fails closed as busy when the limiter cannot answer', async () => {
    const { service, x, limiter } = setup();
    limiter.take.mockRejectedValueOnce(new Error('db down'));
    await expect(service.create(visitor, 'dave')).resolves.toEqual({
      status: 'busy',
      retryable: true,
    });
    expect(x.profileByUsername).not.toHaveBeenCalled();
  });

  it('gives the client its charge back when X refused without billing', async () => {
    for (const error of [
      new XApiBusyError('429', 429),
      new XApiBusyError('402', 402),
      new XApiAuthError(401),
    ]) {
      const { service, x, limiter, credits } = setup();
      x.profileByUsername.mockRejectedValueOnce(error);
      await service.create(visitor, 'dave');
      expect(limiter.release).toHaveBeenCalledTimes(1);
      expect(limiter.charged()).toBe(0);
      expect(credits.cancelRead).toHaveBeenCalledWith(1);
    }
  });

  it('gives the client its charge back when the spend cap or its check refuses the read', async () => {
    for (const refused of ['cap', 'error']) {
      const { service, x, limiter, credits } = setup();
      credits.startRead.mockResolvedValueOnce({ refused });
      await expect(service.create(visitor, 'dave')).resolves.toEqual({
        status: 'busy',
        retryable: true,
      });
      expect(x.profileByUsername).not.toHaveBeenCalled();
      expect(limiter.charged()).toBe(0);
    }
  });

  it('gives the charge back when X refused the posts retry on a paid profile without billing', async () => {
    const { service, x, limiter } = setup();
    x.originalPosts.mockRejectedValueOnce(
      new XApiBusyError('X did not answer'),
    );
    x.originalPosts.mockRejectedValueOnce(new XApiBusyError('429', 429));
    await service.create(visitor, 'dave');
    // The timed-out read may have been billed: it stays charged.
    expect(limiter.charged()).toBe(1);
    await service.create(visitor, 'dave');
    expect(limiter.charged()).toBe(1);
    expect(limiter.release).toHaveBeenCalledTimes(1);
  });

  it('keeps the charge when X may have billed a read it never answered', async () => {
    const { service, x, limiter } = setup();
    x.profileByUsername.mockRejectedValue(
      new XApiBusyError('X did not answer'),
    );
    await service.create(visitor, 'dave');
    expect(limiter.release).not.toHaveBeenCalled();
    expect(limiter.charged()).toBe(1);
  });

  it('answers busy before charging when no stocks are listed', async () => {
    const { service, catalog, limiter, x } = setup();
    catalog.listPage.mockResolvedValue({ items: [], total: 0, isFresh: true });
    await expect(service.create(visitor, 'dave')).resolves.toEqual({
      status: 'busy',
      retryable: true,
    });
    expect(limiter.take).not.toHaveBeenCalled();
    expect(x.profileByUsername).not.toHaveBeenCalled();
  });

  it('pays once for simultaneous requests for one handle, in any case', async () => {
    const { service, x, limiter, cards } = setup();
    const results = await Promise.all(
      [
        'dave',
        'Dave',
        '@DAVE',
        'x.com/dave',
        'dave',
        'dave',
        'dave',
        'dave',
        'dave',
        'dave',
      ].map((typed, index) =>
        service.create(
          { client: { ...phone, device: `device-${index}` } },
          typed,
        ),
      ),
    );
    expect(new Set(results.map((result) => JSON.stringify(result))).size).toBe(
      1,
    );
    expect(results[0].status).toBe('ready');
    expect(x.profileByUsername).toHaveBeenCalledTimes(1);
    expect(x.originalPosts).toHaveBeenCalledTimes(1);
    expect(limiter.take).toHaveBeenCalledTimes(1);
    expect(cards.replace).toHaveBeenCalledTimes(1);
  });

  it("does not hand one client's limited answer to another waiting on the same handle", async () => {
    const { service, limiter, x } = setup();
    limiter.limits['x-card-read'] = 1;
    // The phone already used its one paid read today.
    await service.create(visitor, 'someone');
    const [phoneAnswer, laptopAnswer] = await Promise.all([
      service.create(visitor, 'dave'),
      service.create({ client: laptop }, 'dave'),
    ]);
    expect(phoneAnswer).toEqual({ status: 'limited', retryAfterSeconds: 3600 });
    expect(laptopAnswer.status).toBe('ready');
    expect(x.profileByUsername).toHaveBeenCalledTimes(2);
  });

  it('refreshes for a waiting client when the first one was limited and got the older card', async () => {
    const { service, limiter, x, cards } = setup();
    limiter.limits['x-card-read'] = 1;
    // The phone already used its one paid read today.
    await service.create(visitor, 'someone');
    const old = row({
      id: 'oldCardId001',
      createdAt: daysAgo(CARD_REFRESH_DAYS + 5),
    });
    cards.findActiveByUsername.mockResolvedValue(old);
    cards.findActiveByXUser.mockResolvedValue(old);
    const [phoneAnswer, laptopAnswer] = await Promise.all([
      service.create(visitor, 'dave'),
      service.create({ client: laptop }, 'dave'),
    ]);
    expect(phoneAnswer).toMatchObject({
      status: 'ready',
      card: { id: 'oldCardId001' },
    });
    // The laptop isn't limited, so it reads X and gets the new card.
    expect(laptopAnswer.status).toBe('ready');
    expect(laptopAnswer).not.toMatchObject({ card: { id: 'oldCardId001' } });
    expect(x.profileByUsername).toHaveBeenCalledTimes(2);
  });

  it('skips protected accounts without reading posts, and settles them', async () => {
    const { service, x, credits } = setup();
    x.profileByUsername.mockResolvedValue(profile({ protected: true }));
    for (let i = 0; i < 2; i++)
      await expect(service.create(visitor, 'dave')).resolves.toEqual({
        status: 'no_posts',
      });
    expect(x.originalPosts).not.toHaveBeenCalled();
    expect(x.profileByUsername).toHaveBeenCalledTimes(1);
    expect(credits.release).toHaveBeenCalledWith(1, { profiles: 0, posts: 30 });
  });

  it('reports no_match when nothing points to a listed stock', async () => {
    const { service, tagger, cards } = setup();
    tagger.tag.mockResolvedValue({ label: '', tags: [], themes: [] });
    await expect(service.create(visitor, 'dave')).resolves.toEqual({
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
    await service.create(visitor, 'dave');
    expect(cards.replace.mock.calls[0][0].label).toBeNull();
  });

  it('propagates a failed card lookup after the profile, taking the posts estimate off', async () => {
    const { service, cards, credits, x } = setup();
    cards.findActiveByXUser.mockRejectedValueOnce(new Error('db down'));
    await expect(service.create(visitor, 'dave')).rejects.toThrow('db down');
    expect(credits.release).toHaveBeenCalledWith(1, { profiles: 0, posts: 30 });
    expect(x.originalPosts).not.toHaveBeenCalled();
  });
});

describe('XCardService referrals', () => {
  it('credits the posts card someone came from', async () => {
    const { service, cards } = setup();
    cards.findLive.mockResolvedValue(
      row({ id: 'friendCard01', xUserId: '7', createdBy: 'did:privy:7' }),
    );
    await service.create(visitor, 'dave', 'friendCard01');
    expect(cards.replace.mock.calls[0][0].referredBy).toBe('friendCard01');
  });

  it("credits the referrer's current card for a link to a replaced one", async () => {
    const { service, cards } = setup();
    cards.findLive.mockResolvedValue(row({ id: 'friendNew001', xUserId: '7' }));
    await service.create(visitor, 'dave', 'friendOld001');
    expect(cards.findLive).toHaveBeenCalledWith('friendOld001');
    expect(cards.replace.mock.calls[0][0].referredBy).toBe('friendNew001');
  });

  it('never credits a card for the same X account, an interests card or the same maker', async () => {
    const self = setup();
    self.cards.findLive.mockResolvedValue(
      row({ id: 'myOldCard001', xUserId: '42' }),
    );
    await self.service.create(visitor, 'dave', 'myOldCard001');
    expect(self.cards.replace.mock.calls[0][0].referredBy).toBeNull();

    const interests = setup();
    interests.cards.findLive.mockResolvedValue(
      row({ id: 'interests001', xUserId: null, source: 'interests' }),
    );
    await interests.service.create(visitor, 'dave', 'interests001');
    expect(interests.cards.replace.mock.calls[0][0].referredBy).toBeNull();

    const maker = setup();
    maker.cards.findLive.mockResolvedValue(
      row({ id: 'myAltCard001', xUserId: '7', createdBy: 'did:privy:1' }),
    );
    await maker.service.create(signedIn, 'dave', 'myAltCard001');
    expect(maker.cards.replace.mock.calls[0][0].referredBy).toBeNull();
  });

  it('ignores a ref that is not a card id', async () => {
    const { service, cards } = setup();
    await service.create(visitor, 'dave', '../../x');
    expect(cards.findLive).not.toHaveBeenCalled();
    expect(cards.replace.mock.calls[0][0].referredBy).toBeNull();
  });
});

describe('XCardService.createFromInterests', () => {
  const interests = ['gaming', 'music', 'coffee'];

  it('makes a standalone card under the typed handle without reading X', async () => {
    const { service, cards, x, limiter } = setup();
    const result = await service.createFromInterests(
      signedIn,
      '@Dave',
      interests,
    );
    expect(result).toMatchObject({
      status: 'ready',
      card: { source: 'interests', username: 'Dave', name: 'Dave' },
    });
    expect(x.profileByUsername).not.toHaveBeenCalled();
    const stored = cards.insertInterests.mock.calls[0][0];
    expect(stored).toMatchObject({
      createdBy: 'did:privy:1',
      xUsername: 'Dave',
      xName: 'Dave',
      avatarUrl: null,
      postsRead: 0,
      label: 'Into gaming, music and coffee',
    });
    expect(stored).not.toHaveProperty('referredBy');
    expect(
      stored.picks?.map((pick) => [pick.ticker, pick.theme, pick.posts]),
    ).toEqual([
      ['TTWO', 'picked gaming', 0],
      ['SPOT', 'picked music', 0],
      ['SBUX', 'picked coffee', 0],
    ]);
    expect(limiter.take).toHaveBeenCalledWith('x-card-interests', phone);
  });

  it("is never the handle's card: it doesn't replace, read or return a posts card", async () => {
    const { service, cards } = setup();
    cards.findActiveByUsername.mockResolvedValue(row());
    await expect(
      service.createFromInterests(visitor, 'dave', interests),
    ).resolves.toMatchObject({ card: { source: 'interests' } });
    expect(cards.findActiveByUsername).not.toHaveBeenCalled();
    expect(cards.replace).not.toHaveBeenCalled();
    // And a later posts request still reads X for the handle.
    cards.findActiveByUsername.mockResolvedValue(undefined);
    await service.create(visitor, 'dave');
    expect(cards.replace).toHaveBeenCalledTimes(1);
  });

  it('charges every card to the client limiter and answers limited past it', async () => {
    const { service, cards, limiter } = setup();
    limiter.limits['x-card-interests'] = 2;
    for (let i = 0; i < 2; i++)
      expect(
        (await service.createFromInterests(visitor, 'dave', interests)).status,
      ).toBe('ready');
    await expect(
      service.createFromInterests(visitor, 'dave', interests),
    ).resolves.toEqual({ status: 'limited', retryAfterSeconds: 3600 });
    expect(cards.insertInterests).toHaveBeenCalledTimes(2);
    expect(limiter.charged('x-card-interests')).toBe(2);
  });

  it('gives the charge back when the card could not be stored', async () => {
    const { service, cards, limiter } = setup();
    cards.insertInterests.mockRejectedValueOnce(new Error('db down'));
    await expect(
      service.createFromInterests(visitor, 'dave', interests),
    ).rejects.toThrow('db down');
    expect(limiter.charged('x-card-interests')).toBe(0);
  });

  it('answers no_match without charging when no interest stock is listed', async () => {
    const { service, catalog, limiter } = setup();
    catalog.listPage.mockResolvedValue({ items: [], total: 0, isFresh: true });
    await expect(
      service.createFromInterests(visitor, 'dave', interests),
    ).resolves.toEqual({ status: 'no_match' });
    expect(limiter.take).not.toHaveBeenCalled();
  });

  it('rejects anything but three different known interests', async () => {
    const { service } = setup();
    for (const picked of [
      ['gaming'],
      ['gaming', 'gaming', 'music'],
      ['gaming', 'music', 'golf'],
    ]) {
      await expect(
        service.createFromInterests(visitor, 'dave', picked),
      ).rejects.toThrow('Pick three interests.');
    }
  });
});

describe('XCardService.get and recordAction', () => {
  it('rejects malformed ids without a query', async () => {
    const { service, cards } = setup();
    await expect(service.get('../etc')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(cards.findLive).not.toHaveBeenCalled();
  });

  it("answers an old link with the account's current card", async () => {
    const { service, cards } = setup();
    cards.findLive.mockResolvedValue(row({ id: 'newCardId001' }));
    await expect(service.get('oldCardId001')).resolves.toMatchObject({
      id: 'newCardId001',
    });
    cards.findLive.mockResolvedValue(undefined);
    await expect(service.get('oldCardId001')).rejects.toBeInstanceOf(
      NotFoundException,
    );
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

  it('stores a basket split with each new card and shows it on the card', async () => {
    const { service, cards } = setup();
    const result = await service.create(visitor, 'dave');
    if (result.status !== 'ready') throw new Error(result.status);
    const stored = cards.replace.mock.calls[0][0].basket;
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

describe('XCardService spend records and alerts', () => {
  const timeout = () => new XApiBusyError('X did not answer');
  const noPosts = { profiles: 0, posts: 30 };

  it('prices the read for the asked username before calling X', async () => {
    const { service, credits, x } = setup();
    await service.create(signedIn, 'Dave');
    expect(credits.startRead).toHaveBeenCalledWith(
      { privyUserId: 'did:privy:1', xUsername: 'dave' },
      1,
      30,
    );
    expect(credits.startRead.mock.invocationCallOrder[0]).toBeLessThan(
      x.profileByUsername.mock.invocationCallOrder[0],
    );
  });

  it('records the profile and the posts only once X returned each', async () => {
    const { service, credits, x } = setup();
    await service.create(visitor, 'dave');
    expect(credits.record.mock.calls).toEqual([
      [1, { profiles: 1, posts: 0 }, { profiles: 1, posts: 0 }],
      [1, { profiles: 0, posts: 3 }, { profiles: 0, posts: 30 }],
    ]);
    expect(credits.record.mock.invocationCallOrder[0]).toBeGreaterThan(
      x.profileByUsername.mock.invocationCallOrder[0],
    );
  });

  it('records no spend for reads X refused or never answered', async () => {
    for (const error of [
      new XApiAuthError(401),
      new XApiBusyError('402', 402),
      timeout(),
    ]) {
      const { service, credits, x } = setup();
      x.profileByUsername.mockRejectedValue(error);
      await service.create(visitor, 'dave');
      expect(credits.record).not.toHaveBeenCalled();
    }
  });

  it('alerts when X is out of credits, but not on a rate limit', async () => {
    const broke = setup();
    broke.x.profileByUsername.mockRejectedValue(new XApiBusyError('402', 402));
    await expect(broke.service.create(visitor, 'dave')).resolves.toEqual({
      status: 'busy',
      retryable: true,
    });
    expect(broke.credits.exhausted).toHaveBeenCalled();
    const limited = setup();
    limited.x.profileByUsername.mockRejectedValue(
      new XApiBusyError('429', 429),
    );
    await limited.service.create(visitor, 'dave');
    expect(limited.credits.exhausted).not.toHaveBeenCalled();
  });

  it('alerts the operator when X refuses the token', async () => {
    for (const status of [401, 403]) {
      const { service, x, credits } = setup();
      x.profileByUsername.mockRejectedValue(new XApiAuthError(status));
      await expect(service.create(visitor, 'dave')).resolves.toEqual({
        status: 'unavailable',
      });
      expect(credits.authFailed).toHaveBeenCalledWith(status);
    }
  });

  it('keeps the estimate of a profile read X may have billed, and gives back the posts never asked for', async () => {
    const { service, x, credits } = setup();
    x.profileByUsername.mockRejectedValueOnce(timeout());
    await service.create(visitor, 'dave');
    expect(credits.cancelRead).not.toHaveBeenCalled();
    expect(credits.release).toHaveBeenCalledWith(1, noPosts);
  });

  it('takes the posts estimate off a paid profile when X refused the posts without billing', async () => {
    const { service, x, credits } = setup();
    x.originalPosts.mockRejectedValueOnce(new XApiBusyError('429', 429));
    await service.create(visitor, 'dave');
    expect(credits.cancelRead).not.toHaveBeenCalled();
    expect(credits.release).toHaveBeenCalledWith(1, noPosts);
  });

  it('keeps a paid profile when the posts read fails, and retries only the posts on the same read', async () => {
    const { service, x, credits } = setup();
    x.originalPosts.mockRejectedValueOnce(timeout());
    await expect(service.create(visitor, 'dave')).resolves.toEqual({
      status: 'busy',
    });
    expect(credits.release).not.toHaveBeenCalled();
    expect((await service.create(visitor, 'dave')).status).toBe('ready');
    expect(x.profileByUsername).toHaveBeenCalledTimes(1);
    expect(x.originalPosts).toHaveBeenCalledTimes(2);
    expect(credits.startRead).toHaveBeenCalledTimes(1);
    expect(credits.extendRead).toHaveBeenCalledWith(1, 0, 30);
  });

  it('retries the posts on the paid profile read once, then starts a new read', async () => {
    const { service, x, credits } = setup();
    x.originalPosts.mockRejectedValueOnce(timeout());
    x.originalPosts.mockRejectedValueOnce(timeout());
    await service.create(visitor, 'dave');
    await service.create(visitor, 'dave');
    expect(credits.startRead).toHaveBeenCalledTimes(1);
    expect(credits.extendRead).toHaveBeenCalledTimes(1);
    expect((await service.create(visitor, 'dave')).status).toBe('ready');
    expect(credits.startRead).toHaveBeenCalledTimes(2);
    expect(credits.startRead.mock.calls[1]).toEqual([
      { privyUserId: null, xUsername: 'dave' },
      0,
      30,
    ]);
    expect(x.profileByUsername).toHaveBeenCalledTimes(1);
  });

  it("starts today's own read when the paid profile's read is from before midnight", async () => {
    const { service, x, credits } = setup();
    x.originalPosts.mockRejectedValueOnce(timeout());
    await service.create(visitor, 'dave');
    credits.extendRead.mockResolvedValueOnce({ refused: 'missing' });
    expect((await service.create(visitor, 'dave')).status).toBe('ready');
    expect(credits.startRead).toHaveBeenCalledTimes(2);
    expect(x.profileByUsername).toHaveBeenCalledTimes(1);
  });

  it('answers busy without calling X when the cap refuses a retry on the paid read', async () => {
    const { service, x, credits, limiter } = setup();
    x.originalPosts.mockRejectedValueOnce(timeout());
    await service.create(visitor, 'dave');
    credits.extendRead.mockResolvedValueOnce({ refused: 'cap' });
    await expect(service.create(visitor, 'dave')).resolves.toEqual({
      status: 'busy',
      retryable: true,
    });
    expect(x.originalPosts).toHaveBeenCalledTimes(1);
    // The refused retry cost nothing: only the first attempt stays charged.
    expect(limiter.charged()).toBe(1);
  });
});

describe('XCardService saved reads', () => {
  afterEach(() => jest.restoreAllMocks());

  /** Moves the clock forward by `ms` for the service's TTL checks. */
  function advance(ms: number) {
    const now = Date.now() + ms;
    jest.spyOn(Date, 'now').mockReturnValue(now);
  }

  it('retries a failed tagging from the kept posts without paying X or charging again', async () => {
    const { service, tagger, x, credits, limiter } = setup();
    tagger.tag.mockResolvedValueOnce(null);
    await expect(service.create(visitor, 'dave')).resolves.toEqual({
      status: 'busy',
    });
    expect((await service.create(visitor, 'dave')).status).toBe('ready');
    expect(x.profileByUsername).toHaveBeenCalledTimes(1);
    expect(x.originalPosts).toHaveBeenCalledTimes(1);
    expect(tagger.tag).toHaveBeenCalledTimes(2);
    expect(credits.record).toHaveBeenCalledTimes(2);
    expect(limiter.take).toHaveBeenCalledTimes(1);
  });

  it('retries a failed save from the kept posts without paying X again', async () => {
    const { service, cards, x } = setup();
    cards.replace.mockRejectedValueOnce(new Error('db down'));
    await expect(service.create(visitor, 'dave')).rejects.toThrow('db down');
    expect((await service.create(visitor, 'dave')).status).toBe('ready');
    expect(x.profileByUsername).toHaveBeenCalledTimes(1);
  });

  it('reads X again once the kept posts are an hour old', async () => {
    const { service, tagger, x } = setup();
    tagger.tag.mockResolvedValueOnce(null);
    await service.create(visitor, 'dave');
    advance(READ_KEEP_MS + 1);
    expect((await service.create(visitor, 'dave')).status).toBe('ready');
    expect(x.profileByUsername).toHaveBeenCalledTimes(2);
  });

  it('calls the model at most twice per kept read, then answers busy for the day', async () => {
    const { service, tagger, x } = setup();
    tagger.tag.mockResolvedValue(null);
    for (let i = 0; i < 5; i++)
      await expect(service.create(visitor, 'dave')).resolves.toEqual({
        status: 'busy',
      });
    expect(tagger.tag).toHaveBeenCalledTimes(2);
    expect(x.originalPosts).toHaveBeenCalledTimes(1);
  });

  it('counts the model call before it is made, so a failed save after it still counts', async () => {
    const { service, cards, tagger, x } = setup();
    cards.replace.mockRejectedValue(new Error('db down'));
    await expect(service.create(visitor, 'dave')).rejects.toThrow('db down');
    await expect(service.create(visitor, 'dave')).rejects.toThrow('db down');
    for (let i = 0; i < 3; i++)
      await expect(service.create(visitor, 'dave')).resolves.toEqual({
        status: 'busy',
      });
    expect(tagger.tag).toHaveBeenCalledTimes(2);
    expect(x.originalPosts).toHaveBeenCalledTimes(1);
  });

  it('repeats a no_match answer for a day without reading X, the model or the limiter', async () => {
    const { service, tagger, x, limiter } = setup();
    tagger.tag.mockResolvedValue({ label: '', tags: [], themes: [] });
    for (let i = 0; i < 2; i++)
      await expect(service.create(visitor, 'dave')).resolves.toEqual({
        status: 'no_match',
      });
    expect(x.profileByUsername).toHaveBeenCalledTimes(1);
    expect(tagger.tag).toHaveBeenCalledTimes(1);
    expect(limiter.take).toHaveBeenCalledTimes(1);
    advance(OUTCOME_KEEP_MS + 1);
    await service.create(visitor, 'dave');
    expect(x.profileByUsername).toHaveBeenCalledTimes(2);
  });

  it("repeats an X account's answer when it is asked for under a new handle", async () => {
    const { service, tagger, x } = setup();
    tagger.tag.mockResolvedValue({ label: '', tags: [], themes: [] });
    await service.create(visitor, 'dave');
    x.profileByUsername.mockResolvedValue(profile({ username: 'newdave' }));
    await expect(service.create(visitor, 'newdave')).resolves.toEqual({
      status: 'no_match',
    });
    // The new handle's profile had to be read to learn the account; the posts did not.
    expect(x.originalPosts).toHaveBeenCalledTimes(1);
    expect(tagger.tag).toHaveBeenCalledTimes(1);
  });

  it('repeats a no_posts answer for an empty account without reading X', async () => {
    const { service, x } = setup();
    x.profileByUsername.mockResolvedValue(profile({ description: '' }));
    x.originalPosts.mockResolvedValue([]);
    for (let i = 0; i < 2; i++)
      await expect(service.create(visitor, 'dave')).resolves.toEqual({
        status: 'no_posts',
      });
    expect(x.profileByUsername).toHaveBeenCalledTimes(1);
  });

  it('forgets the kept read once the card is made', async () => {
    const { service, cards, x } = setup();
    expect((await service.create(visitor, 'dave')).status).toBe('ready');
    // The card is stale (say, a month later): a new read, not the kept posts.
    cards.findActiveByUsername.mockResolvedValue(
      row({ createdAt: daysAgo(CARD_REFRESH_DAYS + 1) }),
    );
    expect((await service.create(visitor, 'dave')).status).toBe('ready');
    expect(x.profileByUsername).toHaveBeenCalledTimes(2);
  });

  it('waits for a card being made for the handle before deciding again', async () => {
    const { service, cards, x } = setup();
    const answer = deferred<XProfile>();
    x.profileByUsername.mockReturnValueOnce(answer.promise);
    const first = service.create(visitor, 'dave');
    await Promise.resolve();
    // A different client asking at the same time shares the same answer.
    const second = service.create({ client: laptop }, 'dave');
    answer.resolve(profile());
    const [a, b] = await Promise.all([first, second]);
    expect(a).toEqual(b);
    expect(cards.replace).toHaveBeenCalledTimes(1);
  });
});

describe('XCardService opt-outs', () => {
  const picks = ['ai', 'music', 'coffee'];

  it('answers opted_out for an opted-out handle before the cache, the limiter or X', async () => {
    const { service, cards, x, limiter, catalog } = setup();
    await service.optOut('@Dave');
    for (const typed of ['dave', 'DAVE', 'https://x.com/Dave'])
      await expect(service.create(visitor, typed)).resolves.toEqual({
        status: 'opted_out',
      });
    await expect(
      service.createFromInterests(visitor, 'dave', picks),
    ).resolves.toEqual({ status: 'opted_out' });
    expect(cards.findActiveByUsername).not.toHaveBeenCalled();
    expect(catalog.listPage).not.toHaveBeenCalled();
    expect(x.profileByUsername).not.toHaveBeenCalled();
    expect(limiter.take).not.toHaveBeenCalled();
    expect(cards.replace).not.toHaveBeenCalled();
    expect(cards.insertInterests).not.toHaveBeenCalled();
  });

  it('answers opted_out when an old name resolves to an opted-out account, without reading posts', async () => {
    const { service, cards, x, credits } = setup();
    await service.optOut('dave');
    x.profileByUsername.mockResolvedValue(profile({ username: 'Dave' }));
    await expect(service.create(visitor, 'olddave')).resolves.toEqual({
      status: 'opted_out',
    });
    expect(x.originalPosts).not.toHaveBeenCalled();
    expect(cards.findActiveByXUser).not.toHaveBeenCalled();
    expect(cards.rename).not.toHaveBeenCalled();
    expect(cards.replace).not.toHaveBeenCalled();
    // The profile was paid for; the posts estimate is taken off.
    expect(credits.release).toHaveBeenCalledWith(1, { profiles: 0, posts: 30 });
  });

  it('answers opted_out from a kept read whose account opted out since', async () => {
    const { service, cards, tagger, x } = setup();
    x.profileByUsername.mockResolvedValue(profile({ username: 'Dave' }));
    tagger.tag.mockResolvedValueOnce(null);
    // The posts are kept under the old name the visitor typed.
    await expect(service.create(visitor, 'olddave')).resolves.toEqual({
      status: 'busy',
    });
    await service.optOut('dave');
    await expect(service.create(visitor, 'olddave')).resolves.toEqual({
      status: 'opted_out',
    });
    expect(tagger.tag).toHaveBeenCalledTimes(1);
    expect(x.originalPosts).toHaveBeenCalledTimes(1);
    expect(cards.replace).not.toHaveBeenCalled();
  });

  it('answers opted_out instead of renaming a card to an opted-out username', async () => {
    const { service, cards, x } = setup();
    x.profileByUsername.mockResolvedValue(profile({ username: 'NewDave' }));
    cards.findActiveByXUser.mockResolvedValue(
      row({ xUsername: 'dave', createdAt: daysAgo(3) }),
    );
    // Opted out between the check and the rename: the repository refuses it.
    cards.isOptedOut.mockResolvedValueOnce(false).mockResolvedValueOnce(false);
    cards.rename.mockRejectedValueOnce(new XCardOptedOutError());
    await expect(service.create(visitor, 'newdave')).resolves.toEqual({
      status: 'opted_out',
    });
  });

  it('forgets kept reads and settled answers for the handle and its X account', async () => {
    const { service, tagger, reader } = setup();
    tagger.tag.mockResolvedValueOnce(null);
    await service.create(visitor, 'dave');
    reader.memory.settle(accountKey('42'), 'no_match');
    expect(reader.memory.read(handleKey('dave'))).toBeDefined();
    await expect(service.optOut('DAVE')).resolves.toEqual({ ok: true });
    expect(reader.memory.read(handleKey('dave'))).toBeUndefined();
    expect(reader.memory.outcome(handleKey('dave'))).toBeUndefined();
    expect(reader.memory.outcome(accountKey('42'))).toBeUndefined();
  });

  it('stores no card when the opt-out lands while the posts are being read', async () => {
    const { service, cards, x, tagger } = setup();
    const posts = deferred<{ id: string; text: string }[]>();
    const reading = deferred<void>();
    x.originalPosts.mockImplementationOnce(() => {
      reading.resolve();
      return posts.promise;
    });
    const making = service.create(visitor, 'dave');
    const waiting = service.create({ client: laptop }, 'dave');
    await reading.promise;
    await service.optOut('dave');
    posts.resolve([{ id: '1', text: 'coffee' }]);
    await expect(making).resolves.toEqual({ status: 'opted_out' });
    await expect(waiting).resolves.toEqual({ status: 'opted_out' });
    expect(tagger.tag).not.toHaveBeenCalled();
    expect(cards.replace).not.toHaveBeenCalled();
    // A request after the opt-out never joins the one that started before it.
    await expect(service.create(visitor, 'dave')).resolves.toEqual({
      status: 'opted_out',
    });
    expect(x.profileByUsername).toHaveBeenCalledTimes(1);
  });

  it('stores no card when the opt-out lands after the last check, as the card is stored', async () => {
    const { service, cards, tagger, reader } = setup();
    const tagging = deferred<void>();
    const tagged = deferred<unknown>();
    tagger.tag.mockImplementationOnce(() => {
      tagging.resolve();
      return tagged.promise;
    });
    const making = service.create(visitor, 'dave');
    await tagging.promise;
    await service.optOut('dave');
    tagged.resolve({
      label: 'Coffee-fuelled builder',
      tags: [{ post: 1, ticker: 'SBUX' }],
      themes: [],
    });
    await expect(making).resolves.toEqual({ status: 'opted_out' });
    // The repository refused the store inside its transaction.
    expect(cards.replace).toHaveBeenCalledTimes(1);
    await expect(cards.replace.mock.results[0].value).rejects.toBeInstanceOf(
      XCardOptedOutError,
    );
    expect(reader.memory.read(handleKey('dave'))).toBeUndefined();
  });

  it('gives the interests charge back when the opt-out lands while the card is stored', async () => {
    const { service, cards, limiter } = setup();
    cards.insertInterests.mockRejectedValueOnce(new XCardOptedOutError());
    await expect(
      service.createFromInterests(visitor, 'dave', picks),
    ).resolves.toEqual({ status: 'opted_out' });
    expect(limiter.charged('x-card-interests')).toBe(0);
  });

  it('answers ok for a handle with no cards, refuses junk and logs counts only', async () => {
    const { service, cards } = setup();
    const log = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    try {
      cards.optOut.mockResolvedValueOnce({ cards: 0, xUserIds: [] });
      await expect(service.optOut('nobodyhere')).resolves.toEqual({
        ok: true,
      });
      expect(cards.optOut).toHaveBeenCalledWith('nobodyhere');
      expect(log).toHaveBeenCalledWith({
        msg: 'X card handle opted out',
        cards: 0,
      });
      expect(JSON.stringify(log.mock.calls)).not.toContain('nobodyhere');
      for (const typed of ['', 'dave smith', 'x.com/home', 'a'.repeat(16)])
        await expect(service.optOut(typed)).rejects.toBeInstanceOf(
          BadRequestException,
        );
      expect(cards.optOut).toHaveBeenCalledTimes(1);
    } finally {
      log.mockRestore();
    }
  });

  describe('by X account, after it renamed', () => {
    /** Account 42 now shows as alice2; `dave` (its old handle) opted out. */
    const renamed = () => profile({ id: '42', username: 'alice2' });

    it('answers opted_out for the account under its new handle, before the posts', async () => {
      const { service, cards, x } = setup();
      await service.optOut('dave');
      x.profileByUsername.mockResolvedValue(renamed());
      cards.findActiveByXUser.mockResolvedValue(
        row({ xUsername: 'dave', createdAt: daysAgo(3) }),
      );
      await expect(service.create(visitor, 'alice2')).resolves.toEqual({
        status: 'opted_out',
      });
      expect(cards.isOptedOut).toHaveBeenLastCalledWith('alice2', '42');
      expect(x.originalPosts).not.toHaveBeenCalled();
      expect(cards.rename).not.toHaveBeenCalled();
      expect(cards.replace).not.toHaveBeenCalled();
    });

    it('answers opted_out from a kept read of the account', async () => {
      const { service, cards, tagger, x } = setup();
      x.profileByUsername.mockResolvedValue(renamed());
      tagger.tag.mockResolvedValueOnce(null);
      await service.create(visitor, 'alice2');
      await service.optOut('dave');
      await expect(service.create(visitor, 'alice2')).resolves.toEqual({
        status: 'opted_out',
      });
      expect(tagger.tag).toHaveBeenCalledTimes(1);
      expect(cards.replace).not.toHaveBeenCalled();
    });

    it('stores no card when the account opts out while its card is being tagged', async () => {
      const { service, cards, tagger, x } = setup();
      x.profileByUsername.mockResolvedValue(renamed());
      const tagging = deferred<void>();
      const tagged = deferred<unknown>();
      tagger.tag.mockImplementationOnce(() => {
        tagging.resolve();
        return tagged.promise;
      });
      const making = service.create(visitor, 'alice2');
      await tagging.promise;
      await service.optOut('dave');
      tagged.resolve({
        label: 'Coffee-fuelled builder',
        tags: [{ post: 1, ticker: 'SBUX' }],
        themes: [],
      });
      await expect(making).resolves.toEqual({ status: 'opted_out' });
      await expect(cards.replace.mock.results[0].value).rejects.toBeInstanceOf(
        XCardOptedOutError,
      );
    });
  });

  it('does not show the old card in place of a failed read once the handle opted out', async () => {
    const { service, cards, x } = setup();
    cards.findActiveByUsername.mockResolvedValue(
      row({ createdAt: daysAgo(CARD_REFRESH_DAYS + 1) }),
    );
    x.profileByUsername.mockImplementationOnce(async () => {
      await service.optOut('dave');
      throw new XApiBusyError('429', 429);
    });
    await expect(service.create(visitor, 'dave')).resolves.toEqual({
      status: 'opted_out',
    });
  });
});

describe('XCardService busy answers the web may retry', () => {
  afterEach(() => jest.restoreAllMocks());

  it('marks busy retryable when X refused a fresh read without billing', async () => {
    const { service, x, limiter } = setup();
    x.profileByUsername.mockRejectedValueOnce(new XApiBusyError('429', 429));
    await expect(service.create(visitor, 'dave')).resolves.toEqual({
      status: 'busy',
      retryable: true,
    });
    expect(limiter.charged()).toBe(0);
  });

  it('never marks busy retryable when X may have billed the read', async () => {
    const { service, x } = setup();
    x.profileByUsername.mockRejectedValueOnce(
      new XApiBusyError('X did not answer'),
    );
    await expect(service.create(visitor, 'dave')).resolves.toEqual({
      status: 'busy',
    });
  });

  it('never marks busy retryable when the profile was paid in the same attempt', async () => {
    const { service, x } = setup();
    x.originalPosts.mockRejectedValueOnce(new XApiBusyError('429', 429));
    await expect(service.create(visitor, 'dave')).resolves.toEqual({
      status: 'busy',
    });
  });

  it('never marks busy retryable when the model failed on posts paid for now', async () => {
    const { service, tagger } = setup();
    tagger.tag.mockResolvedValueOnce(null);
    await expect(service.create(visitor, 'dave')).resolves.toEqual({
      status: 'busy',
    });
  });

  it('marks busy retryable when the model failed on kept posts', async () => {
    const { service, tagger, reader, x } = setup();
    tagger.tag.mockResolvedValue(null);
    await service.create(visitor, 'dave');
    // More model calls allowed for this read than TAG_ATTEMPTS_PER_READ gives today.
    jest.spyOn(reader.memory, 'tagAttempt').mockReturnValue(1);
    await expect(service.create(visitor, 'dave')).resolves.toEqual({
      status: 'busy',
      retryable: true,
    });
    expect(x.originalPosts).toHaveBeenCalledTimes(1);
  });

  it('never marks a busy settled for the day retryable', async () => {
    const { service, tagger } = setup();
    tagger.tag.mockResolvedValue(null);
    await service.create(visitor, 'dave');
    for (let i = 0; i < 2; i++)
      await expect(service.create(visitor, 'dave')).resolves.toEqual({
        status: 'busy',
      });
  });
});

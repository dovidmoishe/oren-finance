import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import type { WrappedStats } from '../../types/wrapped';
import type { Database } from '../database/database.provider';
import { WRAPPED_LOOKUP_OWNER } from './wrapped.address-limit';
import { WrappedRepository, type NewWrappedRow } from './wrapped.repository';

const url = process.env.MCP_TEST_POSTGRES_URL;
const databaseSuite = url ? describe : describe.skip;

const stats: WrappedStats = {
  kind: 'stocks',
  year: 2026,
  trades: 3,
  buys: 2,
  sells: 1,
  stocks: 2,
  activeDays: 2,
  topStocks: [{ assetId: 'aapl', ticker: 'AAPL', name: 'Apple', trades: 2 }],
  weekendShare: 0,
  nightShare: 0.333,
  holdings: [],
  persona: 'explorer',
  medianHoldDays: null,
  roundTrips: 0,
  partial: false,
};

const cryptoStats: WrappedStats = { ...stats, kind: 'crypto', trades: 5 };
const noCrypto = {
  cryptoStats: null,
  cryptoPrivate: null,
};

function newCard(overrides: Partial<NewWrappedRow> = {}): NewWrappedRow {
  return {
    id: randomBytes(9).toString('base64url'),
    privyUserId: 'did:privy:alice',
    wallet: `w${randomBytes(16).toString('hex')}`,
    year: 2026,
    name: 'Alice',
    username: 'alice',
    avatarUrl: 'https://pbs.twimg.com/a_400x400.jpg',
    ...overrides,
  };
}

databaseSuite('Wrapped cards in Postgres', () => {
  let client: ReturnType<typeof postgres>;
  let cards: WrappedRepository;

  beforeAll(async () => {
    const target = new URL(url!);
    if (
      !['localhost', '127.0.0.1'].includes(target.hostname) ||
      target.pathname !== '/oren_mcp_test'
    )
      throw new Error(
        'Wrapped tests require the disposable local oren_mcp_test database',
      );
    client = postgres(url!, { max: 4 });
    const db = drizzle(client) as unknown as Database;
    await migrate(db, { migrationsFolder: resolve('lib/db/migrations') });
    cards = new WrappedRepository(db);
  }, 90_000);

  afterAll(async () => {
    await client?.end({ timeout: 5 });
  });

  it('numbers cards in the order they are made and starts them building', async () => {
    const first = await cards.insertBuilding(newCard());
    const second = await cards.insertBuilding(newCard());
    expect(second!.serial).toBeGreaterThan(first!.serial);
    expect(first).toMatchObject({
      status: 'building',
      scanned: 0,
      total: null,
      shareAmounts: false,
      stats: null,
    });
  });

  it('keeps one active card per wallet and year', async () => {
    const wallet = `w${randomBytes(16).toString('hex')}`;
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        cards.insertBuilding(newCard({ wallet })),
      ),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
    const winner = results.find(Boolean)!;
    expect((await cards.findActiveByWallet(wallet, 2026))?.id).toBe(winner.id);
    expect(
      await cards.insertBuilding(newCard({ wallet, year: 2025 })),
    ).toBeDefined();
  });

  it('records progress, then the finished stats', async () => {
    const card = (await cards.insertBuilding(newCard()))!;
    await cards.progress(card.id, card.buildId!, { scanned: 100, total: 450 });
    expect(await cards.findActive(card.id)).toMatchObject({
      scanned: 100,
      total: 450,
    });
    await cards.finish(card.id, card.buildId!, {
      status: 'ready',
      stats,
      private: { volumeUsd: 1234.5, biggestTradeUsd: 800 },
      cryptoStats,
      cryptoPrivate: { volumeUsd: 20, biggestTradeUsd: 15 },
    });
    const ready = await cards.findActive(card.id);
    expect(ready).toMatchObject({
      status: 'ready',
      kind: 'stocks',
      stats,
      private: { volumeUsd: 1234.5, biggestTradeUsd: 800 },
      cryptoStats,
      cryptoPrivate: { volumeUsd: 20, biggestTradeUsd: 15 },
    });
    // A finished card takes no more progress or results from a late build.
    await cards.progress(card.id, card.buildId!, { scanned: 5, total: 5 });
    await cards.finish(card.id, card.buildId!, { status: 'failed' });
    expect(await cards.findActive(card.id)).toMatchObject({
      status: 'ready',
      scanned: 100,
    });
  });

  it('restarts a card in place once, keeping its id, number and last stats', async () => {
    const card = (await cards.insertBuilding(newCard()))!;
    await cards.finish(card.id, card.buildId!, {
      status: 'ready',
      ...noCrypto,
      stats,
      private: { volumeUsd: null, biggestTradeUsd: null },
    });
    const seen = (await cards.findActive(card.id))!;
    const identity = { name: null, username: null, avatarUrl: null };
    const [a, b] = await Promise.all([
      cards.restart(card.id, seen.updatedAt, 'did:privy:alice', identity),
      cards.restart(card.id, seen.updatedAt, 'did:privy:alice', identity),
    ]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    const restarted = (a ?? b)!;
    expect(restarted).toMatchObject({
      id: card.id,
      serial: card.serial,
      status: 'building',
      scanned: 0,
      stats,
      name: null,
    });
    // A freshly inserted row can be restarted too: its timestamp round-trips exactly.
    const fresh = (await cards.insertBuilding(newCard()))!;
    expect(
      await cards.restart(fresh.id, fresh.updatedAt, 'did:privy:bob', identity),
    ).toMatchObject({ privyUserId: 'did:privy:bob' });
  });

  it('clears stats when a rebuild finds nothing', async () => {
    const card = (await cards.insertBuilding(newCard()))!;
    await cards.finish(card.id, card.buildId!, { status: 'empty' });
    expect(await cards.findActive(card.id)).toMatchObject({
      status: 'empty',
      stats: null,
      private: null,
      cryptoStats: null,
      cryptoPrivate: null,
    });
  });

  it('lets only the owner share amounts or delete, and scrubs the deleted card', async () => {
    const wallet = `w${randomBytes(16).toString('hex')}`;
    const card = (await cards.insertBuilding(newCard({ wallet })))!;
    await cards.finish(card.id, card.buildId!, {
      status: 'ready',
      stats: null,
      private: null,
      cryptoStats,
      cryptoPrivate: { volumeUsd: 10, biggestTradeUsd: 10 },
    });
    expect(
      await cards.updateChoices(card.id, 'did:privy:mallory', {
        shareAmounts: true,
      }),
    ).toBeUndefined();
    expect(
      await cards.updateChoices(card.id, 'did:privy:alice', {
        shareAmounts: true,
      }),
    ).toMatchObject({ shareAmounts: true });
    // No stocks view, so stocks can't be chosen; crypto can.
    expect(
      await cards.updateChoices(card.id, 'did:privy:alice', { kind: 'stocks' }),
    ).toBeUndefined();
    expect(
      await cards.updateChoices(card.id, 'did:privy:alice', { kind: 'crypto' }),
    ).toMatchObject({ kind: 'crypto' });

    expect(await cards.deleteOwned(card.id, 'did:privy:mallory')).toBe(false);
    expect(await cards.deleteOwned(card.id, 'did:privy:alice')).toBe(true);
    expect(await cards.deleteOwned(card.id, 'did:privy:alice')).toBe(false);
    expect(await cards.findActive(card.id)).toBeUndefined();
    expect(await cards.findActiveByWallet(wallet, 2026)).toBeUndefined();
    const [scrubbed] = await client<
      {
        wallet: string;
        stats: unknown;
        private: unknown;
        crypto_stats: unknown;
        crypto_private: unknown;
        name: string | null;
        avatar_url: string | null;
        share_amounts: boolean;
      }[]
    >`SELECT wallet, stats, private, crypto_stats, crypto_private, name, avatar_url, share_amounts
      FROM wrapped_cards WHERE id = ${card.id}`;
    expect(scrubbed).toEqual({
      wallet: '',
      stats: null,
      private: null,
      crypto_stats: null,
      crypto_private: null,
      name: null,
      avatar_url: null,
      share_amounts: false,
    });
    // The wallet can make a new card after deleting the old one.
    expect(await cards.insertBuilding(newCard({ wallet }))).toBeDefined();
  });

  it('features only allowed, ready, live picks, in section and position order', async () => {
    // A year no other test uses, so their cards never mix with these.
    const year = 2041;
    const ready = async (allow: boolean) => {
      const card = (await cards.insertBuilding(newCard({ year })))!;
      await cards.finish(card.id, card.buildId!, {
        status: 'ready',
        stats,
        private: { volumeUsd: 1, biggestTradeUsd: 1 },
        ...noCrypto,
      });
      await client`UPDATE wrapped_cards SET allow_featuring = ${allow} WHERE id = ${card.id}`;
      return card.id;
    };
    const second = await ready(true);
    const first = await ready(true);
    const notAllowed = await ready(false);
    const expired = await ready(true);
    const pick = (
      cardId: string,
      position: number,
      endsAt: Date | null = null,
    ) =>
      client`
        INSERT INTO wrapped_featured (card_id, kind, year, position, title, created_by, starts_at, ends_at)
        VALUES (${cardId}, 'stocks', ${year}, ${position}, ${'Pick ' + position}, 'test',
                now() - interval '1 day', ${endsAt?.toISOString() ?? null})`;
    await pick(second, 2);
    await pick(first, 1);
    await pick(notAllowed, 0);
    await pick(expired, 3, new Date(Date.now() - 60_000));

    const live = await cards.featured(year);
    expect(live.map((row) => row.card.id)).toEqual([first, second]);
    expect(live[0]).toMatchObject({
      section: 'featured',
      title: 'Pick 1',
      kind: 'stocks',
    });

    // A deleted card's picks go with it.
    await client`DELETE FROM wrapped_cards WHERE id = ${first}`;
    expect((await cards.featured(year)).map((row) => row.card.id)).toEqual([
      second,
    ]);
  });

  it('rejects malformed featured picks at the database', async () => {
    const card = (await cards.insertBuilding(newCard({ year: 2042 })))!;
    await expect(
      client`INSERT INTO wrapped_featured (card_id, kind, year, section, created_by)
             VALUES (${card.id}, 'stocks', 2042, ${'Bad Section!'}, 'test')`,
    ).rejects.toThrow();
    await expect(
      client`INSERT INTO wrapped_featured (card_id, kind, year, created_by, starts_at, ends_at)
             VALUES (${card.id}, 'stocks', 2042, 'test', now(), now() - interval '1 hour')`,
    ).rejects.toThrow();
  });

  it('rejects malformed ids and unknown statuses at the database', async () => {
    await expect(
      cards.insertBuilding(newCard({ id: 'not-twelve' })),
    ).rejects.toThrow();
    const card = (await cards.insertBuilding(newCard()))!;
    await expect(
      client`UPDATE wrapped_cards SET status = 'done' WHERE id = ${card.id}`,
    ).rejects.toThrow();
    await expect(
      client`UPDATE wrapped_cards SET kind = 'bonds' WHERE id = ${card.id}`,
    ).rejects.toThrow();
  });
  it('counts ranks among finished cards of the same year and kind', async () => {
    const year = 2031;
    const ready = async (
      trades: number,
      top: string,
      topTrades: number,
      extra: Partial<NewWrappedRow> = {},
    ) => {
      const card = (await cards.insertBuilding(newCard({ year, ...extra })))!;
      const view = {
        ...stats,
        year,
        trades,
        topStocks: [
          {
            assetId: top,
            ticker: top.toUpperCase(),
            name: top,
            trades: topTrades,
          },
        ],
      };
      await cards.finish(card.id, card.buildId!, {
        status: 'ready',
        stats: view,
        private: { volumeUsd: null, biggestTradeUsd: null },
        cryptoStats: trades === 99 ? { ...view, kind: 'crypto' } : null,
        cryptoPrivate:
          trades === 99 ? { volumeUsd: null, biggestTradeUsd: null } : null,
      });
      return card;
    };
    await ready(10, 'aapl', 6);
    await ready(20, 'aapl', 2);
    await ready(30, 'tsla', 30);
    await ready(99, 'aapl', 50);
    // Still building, deleted, or another year: not counted.
    await cards.insertBuilding(newCard({ year }));
    const gone = await ready(500, 'aapl', 400);
    await cards.deleteOwned(gone.id, 'did:privy:alice');
    await ready(1_000, 'aapl', 900, { year: 2030 });

    expect(
      await cards.rankCounts({
        kind: 'stocks',
        year,
        trades: 20,
        topAssetId: 'aapl',
        topAssetTrades: 2,
      }),
    ).toEqual({ above: 2, total: 4, topAbove: 2, topFans: 3 });
    expect(await cards.rankCounts({ kind: 'crypto', year, trades: 1 })).toEqual(
      {
        above: 1,
        total: 1,
        topAbove: 0,
        topFans: 0,
      },
    );
  });

  it('ignores progress and results from a build that was taken over', async () => {
    const card = (await cards.insertBuilding(newCard()))!;
    const identity = { name: null, username: null, avatarUrl: null };
    const taken = (await cards.restart(
      card.id,
      card.updatedAt,
      'did:privy:alice',
      identity,
    ))!;
    expect(taken.buildId).not.toBe(card.buildId);
    // The stalled first build wakes up late: none of it lands.
    await cards.progress(card.id, card.buildId!, { scanned: 9, total: 9 });
    await cards.finish(card.id, card.buildId!, { status: 'failed' });
    expect(await cards.findActive(card.id)).toMatchObject({
      status: 'building',
      scanned: 0,
    });
    await cards.finish(card.id, taken.buildId!, {
      status: 'ready',
      ...noCrypto,
      stats,
      private: { volumeUsd: null, biggestTradeUsd: null },
    });
    expect(await cards.findActive(card.id)).toMatchObject({ status: 'ready' });
  });

  it('does not carry shared amounts, featuring or the last views over to a new owner', async () => {
    const card = (await cards.insertBuilding(newCard()))!;
    await cards.finish(card.id, card.buildId!, {
      status: 'ready',
      ...noCrypto,
      stats,
      private: { volumeUsd: 5, biggestTradeUsd: 5 },
    });
    await cards.updateChoices(card.id, 'did:privy:alice', {
      shareAmounts: true,
    });
    await client`UPDATE wrapped_cards SET allow_featuring = true WHERE id = ${card.id}`;
    const identity = { name: null, username: null, avatarUrl: null };
    let seen = (await cards.findActive(card.id))!;
    // The same owner rebuilding keeps their choice.
    const same = await cards.restart(
      card.id,
      seen.updatedAt,
      'did:privy:alice',
      identity,
    );
    expect(same).toMatchObject({
      shareAmounts: true,
      allowFeaturing: true,
      stats,
    });
    seen = (await cards.findActive(card.id))!;
    const moved = await cards.restart(
      card.id,
      seen.updatedAt,
      'did:privy:bob',
      identity,
    );
    expect(moved).toMatchObject({
      privyUserId: 'did:privy:bob',
      shareAmounts: false,
      allowFeaturing: false,
      stats: null,
      private: null,
      cryptoStats: null,
      cryptoPrivate: null,
    });
  });

  it('keeps a kind the owner chose mid-rebuild, unless the new build lost that view', async () => {
    const card = (await cards.insertBuilding(newCard()))!;
    const both = {
      status: 'ready' as const,
      stats,
      private: { volumeUsd: null, biggestTradeUsd: null },
      cryptoStats,
      cryptoPrivate: { volumeUsd: null, biggestTradeUsd: null },
    };
    await cards.finish(card.id, card.buildId!, both);
    await cards.updateChoices(card.id, 'did:privy:alice', { kind: 'crypto' });
    const identity = { name: null, username: null, avatarUrl: null };
    let seen = (await cards.findActive(card.id))!;
    const rebuild = (await cards.restart(
      card.id,
      seen.updatedAt,
      'did:privy:alice',
      identity,
    ))!;
    await cards.finish(card.id, rebuild.buildId!, both);
    expect(await cards.findActive(card.id)).toMatchObject({ kind: 'crypto' });

    seen = (await cards.findActive(card.id))!;
    const again = (await cards.restart(
      card.id,
      seen.updatedAt,
      'did:privy:alice',
      identity,
    ))!;
    await cards.finish(card.id, again.buildId!, {
      ...both,
      cryptoStats: null,
      cryptoPrivate: null,
    });
    expect(await cards.findActive(card.id)).toMatchObject({ kind: 'stocks' });
  });

  it('stores an owner card and a lookup card for one wallet without sharing an id', async () => {
    const wallet = `W${randomBytes(21).toString('hex')}`.slice(0, 44);
    const owner = await cards.insertBuilding(
      newCard({ wallet, name: 'Dave', username: 'dave' }),
    );
    const lookup = await cards.insertBuilding(
      newCard({
        wallet,
        privyUserId: WRAPPED_LOOKUP_OWNER,
        name: null,
        username: null,
        avatarUrl: null,
      }),
    );
    expect(owner!.id).not.toBe(lookup!.id);
    expect((await cards.findActiveByWallet(wallet, 2026, 'owner'))?.id).toBe(
      owner!.id,
    );
    expect(
      (await cards.findActiveByWallet(wallet, 2026, 'lookup'))?.privyUserId,
    ).toBe(WRAPPED_LOOKUP_OWNER);
    expect((await cards.findActive(lookup!.id))?.name).toBeNull();
  });

  it('claims addresses, repeats, expiry, and rolls back a refused claim', async () => {
    const hash = randomBytes(32).toString('hex');
    const wallets = ['A', 'B', 'C', 'D', 'E'].map((letter) =>
      letter.repeat(44),
    );
    const now = Date.UTC(2026, 5, 1);
    const claim = (wallet: string, at = now) =>
      cards.beginAddressLookup({
        ipHash: hash,
        wallet,
        scan: false,
        budget: 10,
        now: at,
      });
    expect(await claim(wallets[0])).toBe('ok');
    expect(await claim(wallets[1])).toBe('ok');
    expect(await claim(wallets[2])).toBe('ok');
    expect(await claim(wallets[0], now + 1000)).toBe('ok');
    expect(await claim(wallets[3], now + 1000)).toBe('limited');
    const kept = await client<{ wallet: string }[]>`
      select wallet from wrapped_address_lookups where ip_hash = ${hash}`;
    expect(kept.map((row) => row.wallet).sort()).toEqual(
      [wallets[0], wallets[1], wallets[2]].sort(),
    );

    const expiredAt = new Date(now - 25 * 60 * 60_000).toISOString();
    await client`
      update wrapped_address_lookups
      set seen_at = ${expiredAt}
      where ip_hash = ${hash} and wallet = ${wallets[0]}`;
    expect(await claim(wallets[4], now + 2000)).toBe('ok');
    await client`
      insert into wrapped_address_lookups (ip_hash, wallet, seen_at)
      values (${hash}, ${wallets[0]}, ${expiredAt})`;
    expect(await claim(wallets[3], now + 3000)).toBe('limited');
    const expired = await client<{ wallet: string }[]>`
      select wallet from wrapped_address_lookups
      where ip_hash = ${hash} and wallet = ${wallets[0]}`;
    expect(expired).toHaveLength(1);
  });

  it('does not write a scan or an address when the hourly budget is full', async () => {
    const hash = randomBytes(32).toString('hex');
    const wallet = 'B'.repeat(44);
    expect(
      await cards.beginAddressLookup({
        ipHash: hash,
        wallet,
        scan: true,
        budget: 0,
        now: Date.now(),
      }),
    ).toBe('busy');
    const rows = await client<{ wallet: string }[]>`
      select wallet from wrapped_address_lookups where ip_hash = ${hash}`;
    expect(rows).toHaveLength(0);
  });

  it('lets concurrent claims finish, and only one of two last slots wins', async () => {
    const hash = randomBytes(32).toString('hex');
    const now = Date.UTC(2026, 5, 2);
    const wallets = ['F', 'G', 'H', 'I'].map((letter) => letter.repeat(44));
    expect(
      await cards.beginAddressLookup({
        ipHash: hash,
        wallet: wallets[0],
        scan: false,
        budget: 100,
        now,
      }),
    ).toBe('ok');
    expect(
      await cards.beginAddressLookup({
        ipHash: hash,
        wallet: wallets[1],
        scan: false,
        budget: 100,
        now,
      }),
    ).toBe('ok');
    const raced = await Promise.all(
      [wallets[2], wallets[3]].map((wallet) =>
        cards.beginAddressLookup({
          ipHash: hash,
          wallet,
          scan: false,
          budget: 100,
          now,
        }),
      ),
    );
    expect(raced.filter((result) => result === 'ok')).toHaveLength(1);
    expect(raced.filter((result) => result === 'limited')).toHaveLength(1);
    const counted = await client<{ n: number }[]>`
      select count(*)::int as n from wrapped_address_lookups where ip_hash = ${hash}`;
    expect(Number(counted[0]?.n)).toBe(3);

    const hashes = Array.from({ length: 8 }, () =>
      randomBytes(32).toString('hex'),
    );
    const results = await Promise.all(
      hashes.map((ipHash) =>
        cards.beginAddressLookup({
          ipHash,
          wallet: 'C'.repeat(44),
          scan: false,
          budget: 100,
        }),
      ),
    );
    expect(results.every((result) => result === 'ok')).toBe(true);
  });

  it('admits only three wallets when many claims race on the database clock', async () => {
    for (let round = 0; round < 20; round += 1) {
      const hash = randomBytes(32).toString('hex');
      const wallets = Array.from({ length: 40 }, (_, index) =>
        `${round.toString(16)}${index.toString(16)}`.padEnd(44, 'a'),
      );
      await Promise.all(
        wallets.map((wallet) =>
          cards.beginAddressLookup({
            ipHash: hash,
            wallet,
            scan: false,
            budget: 100,
          }),
        ),
      );
      const counted = await client<{ n: number }[]>`
        select count(*)::int as n from wrapped_address_lookups where ip_hash = ${hash}`;
      expect(Number(counted[0]?.n)).toBe(3);
    }
  });
});

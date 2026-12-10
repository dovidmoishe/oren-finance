import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import type { Database } from '../database/database.provider';
import { asRawAmount } from '../common/amount';
import type { AppEnv } from '../config/env.schema';
import { XCreditMonitor } from './x-card.credits';
import { XCardRepository, type NewXCardRow } from './x-card.repository';
import { XCreditRepository } from './x-credit.repository';

const url = process.env.MCP_TEST_POSTGRES_URL;
const databaseSuite = url ? describe : describe.skip;

function newCard(overrides: Partial<NewXCardRow> = {}): NewXCardRow {
  return {
    id: randomBytes(9).toString('base64url'),
    privyUserId: 'did:privy:alice',
    xUserId: `x-${randomBytes(6).toString('hex')}`,
    xUsername: 'alice',
    xName: 'Alice',
    avatarUrl: 'https://pbs.twimg.com/a_400x400.jpg',
    label: 'Coffee-fuelled builder',
    picks: [{ assetId: 'sbux', ticker: 'SBUX', name: 'Starbucks', posts: 3 }],
    postsRead: 30,
    ...overrides,
  };
}

databaseSuite('X cards in Postgres', () => {
  let client: ReturnType<typeof postgres>;
  let db: Database;
  let cards: XCardRepository;

  beforeAll(async () => {
    const target = new URL(url!);
    if (
      !['localhost', '127.0.0.1'].includes(target.hostname) ||
      target.pathname !== '/oren_mcp_test'
    )
      throw new Error(
        'X card tests require the disposable local oren_mcp_test database',
      );
    client = postgres(url!, { max: 4 });
    db = drizzle(client) as unknown as Database;
    await migrate(db, { migrationsFolder: resolve('lib/db/migrations') });
    cards = new XCardRepository(db);
  }, 90_000);

  afterAll(async () => {
    await client?.end({ timeout: 5 });
  });

  it('numbers cards in the order they are made', async () => {
    const first = await cards.replace(newCard());
    const second = await cards.replace(newCard());
    expect(second.serial).toBeGreaterThan(first.serial);
    expect(await cards.findLive(first.id)).toMatchObject({
      id: first.id,
      xUsername: 'alice',
      picks: [{ ticker: 'SBUX', posts: 3 }],
    });
  });

  it('keeps one active card per X account and scrubs the one it replaces', async () => {
    const xUserId = `x-${randomBytes(6).toString('hex')}`;
    const old = await cards.replace(newCard({ xUserId }));
    const fresh = await cards.replace(newCard({ xUserId }));
    expect((await cards.findActiveByXUser(xUserId))?.id).toBe(fresh.id);
    const [scrubbed] = await client<
      { x_username: string; avatar_url: string | null; picks: unknown[] }[]
    >`SELECT x_username, avatar_url, picks FROM x_cards WHERE id = ${old.id}`;
    expect(scrubbed).toEqual({ x_username: '', avatar_url: null, picks: [] });
  });

  it('settles simultaneous cards for one X account on a single active card', async () => {
    const xUserId = `x-${randomBytes(6).toString('hex')}`;
    const results = await Promise.all(
      Array.from({ length: 4 }, () => cards.replace(newCard({ xUserId }))),
    );
    const [{ active }] = await client<{ active: number }[]>`
      SELECT count(*)::int AS active FROM x_cards
      WHERE x_user_id = ${xUserId} AND deleted_at IS NULL`;
    expect(active).toBe(1);
    const winner = await cards.findActiveByXUser(xUserId);
    expect(results.map((row) => row.id)).toContain(winner?.id);
  });

  it('deletes only the owner’s card and keeps the scrubbed row', async () => {
    const card = await cards.replace(newCard());
    expect(
      await cards.deleteOwned(card.id, {
        privyUserId: 'did:privy:mallory',
        xUserId: 'x-mallory',
      }),
    ).toBeUndefined();
    expect(
      await cards.deleteOwned(card.id, { privyUserId: 'did:privy:alice' }),
    ).toBe(card.xUserId);
    expect(
      await cards.deleteOwned(card.id, { privyUserId: 'did:privy:alice' }),
    ).toBeUndefined();
    expect(await cards.findLive(card.id)).toBeUndefined();
    expect(await cards.findXUserOf(card.id)).toBeUndefined();
    const [kept] = await client<{ deleted: boolean }[]>`
      SELECT deleted_at IS NOT NULL AS deleted FROM x_cards WHERE id = ${card.id}`;
    expect(kept).toEqual({ deleted: true });
  });

  it('lets the X account’s new Oren account delete a card made before X moved', async () => {
    const xUserId = `x-${randomBytes(6).toString('hex')}`;
    const card = await cards.replace(newCard({ xUserId }));
    expect(
      await cards.deleteOwned(card.id, {
        privyUserId: 'did:privy:bob',
        xUserId: 'x-someone-else',
      }),
    ).toBeUndefined();
    expect(
      await cards.deleteOwned(card.id, { privyUserId: 'did:privy:bob' }),
    ).toBeUndefined();
    expect(
      await cards.deleteOwned(card.id, {
        privyUserId: 'did:privy:bob',
        xUserId,
      }),
    ).toBe(xUserId);
    expect(await cards.findActiveByXUser(xUserId)).toBeUndefined();
  });

  it("deletes the account's current card when asked by a replaced card's id", async () => {
    const xUserId = `x-${randomBytes(6).toString('hex')}`;
    const old = await cards.replace(newCard({ xUserId }));
    const current = await cards.replace(newCard({ xUserId }));
    expect(await cards.findXUserOf(old.id)).toBe(xUserId);
    expect(
      await cards.deleteOwned(old.id, { privyUserId: 'did:privy:alice' }),
    ).toBe(xUserId);
    expect(await cards.findLive(current.id)).toBeUndefined();
    expect(await cards.findLive(old.id)).toBeUndefined();
  });

  it('rejects malformed card ids at the database', async () => {
    await expect(
      cards.replace(newCard({ id: 'not-twelve' })),
    ).rejects.toThrow();
  });

  it('counts share clicks and reports referrals without account ids', async () => {
    const since = new Date(Date.now() - 1000);
    const source = await cards.replace(newCard({ xUsername: 'source' }));
    await cards.replace(
      newCard({ referredBy: source.id, source: 'interests', postsRead: 0 }),
    );
    await cards.replace(newCard({ referredBy: source.id }));
    expect(await cards.recordAction(source.id, 'post')).toBe(true);
    expect(await cards.recordAction(source.id, 'post')).toBe(true);
    expect(await cards.recordAction(source.id, 'download')).toBe(true);
    expect(await cards.recordAction('nonexistent1', 'post')).toBe(false);

    const report = await cards.report(since);
    expect(report).toMatchObject({
      referred: 2,
      fromInterests: 1,
      postClicks: 2,
      downloads: 1,
      sharedCards: 1,
    });
    expect(report.topReferrers[0]).toEqual({
      id: source.id,
      username: 'source',
      cards: 2,
    });
    expect(JSON.stringify(report)).not.toContain('did:privy');
  });

  it("answers a replaced card's id with the current card, but not a deleted one", async () => {
    const xUserId = `x-${randomBytes(6).toString('hex')}`;
    const first = await cards.replace(newCard({ xUserId }));
    const second = await cards.replace(newCard({ xUserId }));
    const third = await cards.replace(newCard({ xUserId }));
    expect((await cards.findLive(first.id))?.id).toBe(third.id);
    expect((await cards.findLive(second.id))?.id).toBe(third.id);
    expect((await cards.findLive(third.id))?.id).toBe(third.id);

    expect(
      await cards.deleteOwned(third.id, { privyUserId: 'did:privy:alice' }),
    ).toBe(xUserId);
    expect(await cards.findLive(third.id)).toBeUndefined();
    // A new card after a delete must not revive the deleted card's old links.
    const fresh = await cards.replace(newCard({ xUserId }));
    expect(await cards.findLive(first.id)).toBeUndefined();
    expect(await cards.findLive(third.id)).toBeUndefined();
    expect((await cards.findLive(fresh.id))?.id).toBe(fresh.id);
    expect(await cards.findLive('nonexistent1')).toBeUndefined();
  });

  it("counts referrals through a replaced card for the account's current card", async () => {
    const since = new Date(Date.now() - 1000);
    const xUserId = `x-${randomBytes(6).toString('hex')}`;
    const old = await cards.replace(
      newCard({ xUserId, xUsername: 'replaced-referrer' }),
    );
    await cards.replace(newCard({ referredBy: old.id }));
    const current = await cards.replace(
      newCard({ xUserId, xUsername: 'replaced-referrer' }),
    );
    await cards.replace(newCard({ referredBy: current.id }));
    await cards.replace(newCard({ referredBy: current.id }));

    const { topReferrers } = await cards.report(since);
    expect(topReferrers).toContainEqual({
      id: current.id,
      username: 'replaced-referrer',
      cards: 3,
    });
    expect(topReferrers.map((entry) => entry.id)).not.toContain(old.id);
  });

  it('rethrows a failed replace that is not a race for the same account', async () => {
    const xUserId = `x-${randomBytes(6).toString('hex')}`;
    await cards.replace(newCard({ xUserId }));
    await expect(
      cards.replace(newCard({ xUserId, postsRead: -1 })),
    ).rejects.toThrow();
  });

  /** Starts a read with no limits, estimated at `usd` ($0.0001 units). */
  const start = async (
    credits: XCreditRepository,
    owner: { privyUserId: string; xUserId: string },
    usd = 0n,
  ) => {
    const claim = await credits.startRead(owner, {
      since: new Date(0),
      dailyLimit: Number.MAX_SAFE_INTEGER,
      usd: asRawAmount(usd),
      fitsCap: () => true,
    });
    if (!('readId' in claim)) throw new Error(`refused: ${claim.refused}`);
    return claim.readId;
  };

  it('records every paid read, concurrent ones included', async () => {
    await client`DELETE FROM x_api_reads`;
    const credits = new XCreditRepository(db);
    const owner = { privyUserId: 'did:privy:alice', xUserId: 'x-alice' };
    const ids = await Promise.all(
      Array.from({ length: 50 }, () => start(credits, owner, 100n)),
    );
    expect(await credits.spentSince(undefined)).toBe(5_000n);
    await Promise.all(ids.map((id) => credits.recordRead(id, 1, 0, '0')));
    await credits.recordRead(ids[0], 0, 30, '0.1500');
    await credits.recordRead(ids[1], 0, 0, '-0.0100');
    const [{ reads }] = await client<{ reads: number }[]>`
      SELECT count(*)::int AS reads FROM x_api_reads`;
    expect(reads).toBe(50);
    expect(await credits.spentSince(undefined)).toBe(6_400n);
  });

  it('counts read attempts per Oren or X account for the day, and gives back unbilled ones', async () => {
    await client`DELETE FROM x_api_reads`;
    const credits = new XCreditRepository(db);
    const today = new Date(Date.now() - 60_000);
    const alice = { privyUserId: 'did:privy:alice', xUserId: 'x-alice' };
    const billed = await start(credits, alice, 1_600n);
    await credits.recordRead(billed, 1, 0, '0');
    const refused = await start(credits, alice, 1_600n);
    expect(await credits.readsSince(alice, today)).toBe(2);
    await credits.cancelRead(refused);
    // A read with spend is never given back.
    await credits.cancelRead(billed);
    expect(await credits.readsSince(alice, today)).toBe(1);
    // The same X account from another Oren account still counts.
    expect(
      await credits.readsSince(
        { privyUserId: 'did:privy:other', xUserId: 'x-alice' },
        today,
      ),
    ).toBe(1);
    expect(
      await credits.readsSince(
        { privyUserId: 'did:privy:bob', xUserId: 'x-bob' },
        today,
      ),
    ).toBe(0);
    expect(await credits.readsSince(alice, new Date(Date.now() + 60_000))).toBe(
      0,
    );
  });

  it('gives an alert claim back so the alert can be sent again', async () => {
    const credits = new XCreditRepository(db);
    const key = `test:${randomBytes(4).toString('hex')}`;
    expect(await credits.claimAlert(key)).toBe(true);
    expect(await credits.claimAlert(key)).toBe(false);
    await credits.releaseAlert(key);
    expect(await credits.claimAlert(key)).toBe(true);
  });

  it('estimates X spend and sends each credit alert once', async () => {
    await client`DELETE FROM x_api_reads`;
    await client`DELETE FROM x_card_alerts`;
    const sent: string[] = [];
    const monitor = new XCreditMonitor(
      new XCreditRepository(db),
      {
        sendEmail: (email: { subject: string }) => {
          sent.push(email.subject);
          return Promise.resolve({});
        },
      },
      {
        X_CARD_CREDITS_USD: 1,
        X_CARD_DAILY_USD_CAP: 0,
        X_CARD_ALERT_EMAIL: 'ops@example.test',
      } as AppEnv,
    );
    const owner = { privyUserId: 'did:privy:alice', xUserId: 'x-alice' };
    const read = async (posts: number) => {
      const begun = await monitor.startRead(owner, 1, posts, 100);
      if (!('readId' in begun)) throw new Error(`refused: ${begun.refused}`);
      return begun.readId;
    };
    const record = (readId: number, profiles: number, posts: number) =>
      monitor.record(readId, { profiles, posts }, { profiles, posts });
    await record(await read(30), 1, 30); // $0.16
    expect(sent).toEqual([]);
    await record(await read(70), 1, 70); // $0.36 more: $0.52 in all
    expect(sent).toEqual(['Oren X cards: 50% of X credits used']);
    const last = await read(62);
    await monitor.record(
      last,
      { profiles: 1, posts: 0 },
      { profiles: 1, posts: 0 },
    );
    // 62 posts estimated, 60 returned: $0.31 more, $0.83 in all.
    await monitor.record(
      last,
      { profiles: 0, posts: 60 },
      { profiles: 0, posts: 62 },
    );
    expect(await monitor.spent()).toBeCloseTo(0.83, 2);
    await monitor.extendRead(last, 0, 2);
    await monitor.record(
      last,
      { profiles: 0, posts: 2 },
      { profiles: 0, posts: 2 },
    );
    expect(sent).toEqual([
      'Oren X cards: 50% of X credits used',
      'Oren X cards: 80% of X credits used',
    ]);
    expect(await monitor.spent()).toBeCloseTo(0.84, 2);
    await monitor.exhausted();
    await monitor.exhausted();
    expect(
      sent.filter((subject) => subject.includes('out of credits')),
    ).toHaveLength(1);
  });

  it('stops reads at the daily spend cap and alerts once', async () => {
    await client`DELETE FROM x_api_reads`;
    await client`DELETE FROM x_card_alerts`;
    const sent: string[] = [];
    const monitor = new XCreditMonitor(
      new XCreditRepository(db),
      {
        sendEmail: (email: { subject: string }) => {
          sent.push(email.subject);
          return Promise.resolve({});
        },
      },
      {
        X_CARD_CREDITS_USD: 0,
        X_CARD_DAILY_USD_CAP: 0.32,
        X_CARD_ALERT_EMAIL: 'ops@example.test',
      } as AppEnv,
    );
    const owner = (n: number) => ({
      privyUserId: `did:privy:${n}`,
      xUserId: `x-${n}`,
    });
    for (const n of [1, 2]) {
      // $0.16 each, recorded as the estimate before X answers: $0.32.
      const begun = await monitor.startRead(owner(n), 1, 30, 2);
      if (!('readId' in begun)) throw new Error('refused');
    }
    for (let i = 0; i < 2; i++)
      await expect(monitor.startRead(owner(3), 1, 30, 2)).resolves.toEqual({
        refused: 'cap',
      });
    expect(sent).toEqual(['Oren X cards: daily X spend cap reached']);
  });

  it('holds the daily cap when reads for different X accounts start at once', async () => {
    await client`DELETE FROM x_api_reads`;
    await client`DELETE FROM x_card_alerts`;
    // Separate connections, so the reads really run at the same time.
    const pool = postgres(url!, { max: 20 });
    const monitor = new XCreditMonitor(
      new XCreditRepository(drizzle(pool) as unknown as Database),
      { sendEmail: () => Promise.resolve({}) },
      {
        X_CARD_CREDITS_USD: 0,
        X_CARD_DAILY_USD_CAP: 1, // room for six $0.16 reads
        X_CARD_ALERT_EMAIL: undefined,
      } as AppEnv,
    );
    try {
      const results = await Promise.all(
        Array.from({ length: 20 }, (_, n) =>
          monitor.startRead(
            { privyUserId: `did:privy:c${n}`, xUserId: `x-c${n}` },
            1,
            30,
            2,
          ),
        ),
      );
      expect(results.filter((result) => 'readId' in result)).toHaveLength(6);
      expect(
        results.filter(
          (result) => 'refused' in result && result.refused === 'cap',
        ),
      ).toHaveLength(14);
      expect(await monitor.spent()).toBeCloseTo(0.96, 4);
    } finally {
      await pool.end({ timeout: 5 });
    }
  });

  it('holds the per-account daily limit when one account starts reads at once', async () => {
    await client`DELETE FROM x_api_reads`;
    const pool = postgres(url!, { max: 10 });
    const credits = new XCreditRepository(drizzle(pool) as unknown as Database);
    const owner = { privyUserId: 'did:privy:same', xUserId: 'x-same' };
    try {
      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          credits.startRead(owner, {
            since: new Date(Date.now() - 60_000),
            dailyLimit: 2,
            usd: asRawAmount(1_600n),
            fitsCap: () => true,
          }),
        ),
      );
      expect(results.filter((result) => 'readId' in result)).toHaveLength(2);
    } finally {
      await pool.end({ timeout: 5 });
    }
  });

  it('holds the cap when retries extend reads at once, and refuses a missing read', async () => {
    await client`DELETE FROM x_api_reads`;
    const pool = postgres(url!, { max: 10 });
    const credits = new XCreditRepository(drizzle(pool) as unknown as Database);
    const since = new Date(Date.now() - 60_000);
    // A $1 cap with $0.10 already estimated: room for six $0.15 posts retries.
    const fitsCap = (spent: bigint) => spent + 1_500n <= 10_000n;
    try {
      const readId = await start(
        credits,
        { privyUserId: 'did:privy:r', xUserId: 'x-r' },
        1_000n,
      );
      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          credits.extendRead(readId, {
            since,
            usd: asRawAmount(1_500n),
            fitsCap,
          }),
        ),
      );
      expect(results.filter((result) => 'readId' in result)).toHaveLength(6);
      expect(await credits.spentSince(since)).toBe(10_000n);
      await expect(
        credits.extendRead(-1, {
          since,
          usd: asRawAmount(1n),
          fitsCap: () => true,
        }),
      ).resolves.toEqual({ refused: 'missing' });
      // A read started before the window (yesterday, in UTC days) isn't extended.
      await expect(
        credits.extendRead(readId, {
          since: new Date(Date.now() + 60_000),
          usd: asRawAmount(1n),
          fitsCap: () => true,
        }),
      ).resolves.toEqual({ refused: 'missing' });
    } finally {
      await pool.end({ timeout: 5 });
    }
  });

  it('counts interests cards per account for the day, deleted and replaced ones included', async () => {
    const privyUserId = `did:privy:${randomBytes(4).toString('hex')}`;
    const xUserId = `x-${randomBytes(6).toString('hex')}`;
    const since = new Date(Date.now() - 60_000);
    const first = await cards.replace(
      newCard({ privyUserId, xUserId, source: 'interests' }),
    );
    const second = await cards.replace(
      newCard({ privyUserId, xUserId, source: 'interests' }),
    );
    expect(first.id).not.toBe(second.id);
    // The X account linked to another Oren account counts its cards too.
    const otherOrenAccount = { privyUserId: 'did:privy:someone-else', xUserId };
    expect(await cards.countInterestCardsSince(otherOrenAccount, since)).toBe(
      2,
    );
    await cards.deleteOwned(second.id, { privyUserId });
    await cards.replace(newCard({ privyUserId, xUserId, source: 'posts' }));
    // A delete clears the X id from the account's cards; the Oren account still counts them.
    expect(
      await cards.countInterestCardsSince({ privyUserId, xUserId }, since),
    ).toBe(2);
  });

  it('counts a referral once per referred X account, and cards by account', async () => {
    const since = new Date(Date.now() - 1000);
    const referrer = await cards.replace(
      newCard({ xUsername: 'once-referrer' }),
    );
    const privyUserId = `did:privy:${randomBytes(4).toString('hex')}`;
    const xUserId = `x-${randomBytes(6).toString('hex')}`;
    const before = await cards.report(since);
    // One referred account makes, replaces, deletes and remakes its card, every time
    // through the referrer's link.
    const made = await cards.replace(
      newCard({ privyUserId, xUserId, referredBy: referrer.id }),
    );
    expect(made.referredBy).toBe(referrer.id);
    const remade = await cards.replace(
      newCard({ privyUserId, xUserId, referredBy: referrer.id }),
    );
    expect(remade.referredBy).toBeNull();
    await cards.deleteOwned(remade.id, { privyUserId });
    const again = await cards.replace(
      newCard({ privyUserId, xUserId, referredBy: referrer.id }),
    );
    expect(again.referredBy).toBeNull();

    const after = await cards.report(since);
    expect(after.referred - before.referred).toBe(1);
    expect(after.cards - before.cards).toBe(1);
    expect(after.deleted - before.deleted).toBe(1);
    expect(after.topReferrers).toContainEqual({
      id: referrer.id,
      username: 'once-referrer',
      cards: 1,
    });
    expect(JSON.stringify(after)).not.toContain(xUserId);
    expect(JSON.stringify(after)).not.toContain(privyUserId);
  });
});

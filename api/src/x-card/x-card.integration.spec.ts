import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import type { Database } from '../database/database.provider';
import { asRawAmount } from '../common/amount';
import type { AppEnv } from '../config/env.schema';
import { XCreditMonitor } from './x-card.credits';
import { XCardReportRepository } from './x-card-report.repository';
import { XCardRepository, type NewPostsCard } from './x-card.repository';
import { XCreditRepository, type XReadOwner } from './x-credit.repository';

const url = process.env.MCP_TEST_POSTGRES_URL;
const databaseSuite = url ? describe : describe.skip;

/** A username no other test uses (X allows 15 characters). */
const uniqueName = () => `u${randomBytes(6).toString('hex')}`;

function newInterests(xUsername = uniqueName()) {
  return {
    id: randomBytes(9).toString('base64url'),
    createdBy: null,
    xUsername,
    xName: xUsername,
    avatarUrl: null,
    label: 'Into AI, coffee and gaming',
    picks: [{ assetId: 'sbux', ticker: 'SBUX', name: 'Starbucks', posts: 0 }],
    postsRead: 0,
  };
}

function newCard(overrides: Partial<NewPostsCard> = {}): NewPostsCard {
  return {
    id: randomBytes(9).toString('base64url'),
    createdBy: 'did:privy:alice',
    xUserId: `x-${randomBytes(6).toString('hex')}`,
    xUsername: uniqueName(),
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
  let reports: XCardReportRepository;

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
    reports = new XCardReportRepository(db);
  }, 90_000);

  afterAll(async () => {
    await client?.end({ timeout: 5 });
  });

  it('numbers cards in the order they are made', async () => {
    const first = await cards.replace(newCard({ xUsername: 'Numbered' }));
    const second = await cards.replace(newCard());
    expect(second.serial).toBeGreaterThan(first.serial);
    expect(await cards.findLive(first.id)).toMatchObject({
      id: first.id,
      xUsername: 'Numbered',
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

  it('rejects malformed card ids at the database', async () => {
    await expect(
      cards.replace(newCard({ id: 'not-twelve' })),
    ).rejects.toThrow();
  });

  it('counts share clicks and reports referrals without account ids', async () => {
    const since = new Date(Date.now() - 1000);
    const before = await reports.report(since);
    const sourceName = uniqueName();
    const source = await cards.replace(newCard({ xUsername: sourceName }));
    await cards.insertInterests(newInterests());
    await cards.replace(newCard({ referredBy: source.id }));
    await cards.replace(newCard({ referredBy: source.id }));
    expect(await cards.recordAction(source.id, 'post')).toBe(true);
    expect(await cards.recordAction(source.id, 'post')).toBe(true);
    expect(await cards.recordAction(source.id, 'download')).toBe(true);
    expect(await cards.recordAction('nonexistent1', 'post')).toBe(false);

    const report = await reports.report(since);
    expect(report).toMatchObject({
      referred: 2,
      postClicks: 2,
      downloads: 1,
      sharedCards: 1,
    });
    expect(report.fromPosts - before.fromPosts).toBe(3);
    expect(report.fromInterests - before.fromInterests).toBe(1);
    expect(report.cards - before.cards).toBe(4);
    expect(report.topReferrers[0]).toEqual({
      id: source.id,
      username: sourceName,
      cards: 2,
    });
    expect(JSON.stringify(report)).not.toContain('did:privy');
  });

  it("answers a replaced card's id with the current card", async () => {
    const xUserId = `x-${randomBytes(6).toString('hex')}`;
    const first = await cards.replace(newCard({ xUserId }));
    const second = await cards.replace(newCard({ xUserId }));
    const third = await cards.replace(newCard({ xUserId }));
    expect((await cards.findLive(first.id))?.id).toBe(third.id);
    expect((await cards.findLive(second.id))?.id).toBe(third.id);
    expect((await cards.findLive(third.id))?.id).toBe(third.id);
    expect(await cards.findLive('nonexistent1')).toBeUndefined();
  });

  it("counts referrals through a replaced card for the account's current card", async () => {
    const since = new Date(Date.now() - 1000);
    const xUserId = `x-${randomBytes(6).toString('hex')}`;
    const old = await cards.replace(
      newCard({ xUserId, xUsername: 'replacedReferer' }),
    );
    await cards.replace(newCard({ referredBy: old.id }));
    const current = await cards.replace(
      newCard({ xUserId, xUsername: 'replacedReferer' }),
    );
    await cards.replace(newCard({ referredBy: current.id }));
    await cards.replace(newCard({ referredBy: current.id }));

    const { topReferrers } = await reports.report(since);
    expect(topReferrers).toContainEqual({
      id: current.id,
      username: 'replacedReferer',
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
    owner: XReadOwner,
    usd = 0n,
  ) => {
    const claim = await credits.startRead(owner, {
      since: new Date(0),
      usd: asRawAmount(usd),
      fitsCap: () => true,
    });
    if (!('readId' in claim)) throw new Error(`refused: ${claim.refused}`);
    return claim.readId;
  };

  it('records every paid read, concurrent ones included', async () => {
    await client`DELETE FROM x_api_reads`;
    const credits = new XCreditRepository(db);
    const owner = { privyUserId: 'did:privy:alice', xUsername: 'alice' };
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

  it('records anonymous reads and gives back only reads X billed nothing for', async () => {
    await client`DELETE FROM x_api_reads`;
    const credits = new XCreditRepository(db);
    const anonymous = { privyUserId: null, xUsername: 'alice' };
    const billed = await start(credits, anonymous, 1_600n);
    await credits.recordRead(billed, 1, 0, '0');
    const refused = await start(credits, anonymous, 1_600n);
    await credits.cancelRead(refused);
    // A read with spend is never given back.
    await credits.cancelRead(billed);
    const rows = await client<
      { privy_user_id: string | null; x_username: string }[]
    >`SELECT privy_user_id, x_username FROM x_api_reads`;
    expect(rows).toEqual([{ privy_user_id: null, x_username: 'alice' }]);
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
    const owner = { privyUserId: 'did:privy:alice', xUsername: 'alice' };
    const read = async (posts: number) => {
      const begun = await monitor.startRead(owner, 1, posts);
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
    const owner = (n: number) => ({ privyUserId: null, xUsername: `u${n}` });
    for (const n of [1, 2]) {
      // $0.16 each, recorded as the estimate before X answers: $0.32.
      const begun = await monitor.startRead(owner(n), 1, 30);
      if (!('readId' in begun)) throw new Error('refused');
    }
    for (let i = 0; i < 2; i++)
      await expect(monitor.startRead(owner(3), 1, 30)).resolves.toEqual({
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
          monitor.startRead({ privyUserId: null, xUsername: `c${n}` }, 1, 30),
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
        { privyUserId: 'did:privy:r', xUsername: 'r' },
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

  it('counts a referral once per referred X account, and cards by account', async () => {
    const since = new Date(Date.now() - 1000);
    const referrerName = uniqueName();
    const referrer = await cards.replace(newCard({ xUsername: referrerName }));
    const xUserId = `x-${randomBytes(6).toString('hex')}`;
    const before = await reports.report(since);
    // One referred account's card is made and refreshed, every time through the
    // referrer's link.
    const made = await cards.replace(
      newCard({ xUserId, referredBy: referrer.id }),
    );
    expect(made.referredBy).toBe(referrer.id);
    const remade = await cards.replace(
      newCard({ xUserId, referredBy: referrer.id }),
    );
    expect(remade.referredBy).toBeNull();

    const after = await reports.report(since);
    expect(after.referred - before.referred).toBe(1);
    expect(after.cards - before.cards).toBe(1);
    expect(after.topReferrers).toContainEqual({
      id: referrer.id,
      username: referrerName,
      cards: 1,
    });
    expect(JSON.stringify(after)).not.toContain(xUserId);
    expect(JSON.stringify(after)).not.toContain('did:privy');
  });

  it("keeps one active posts card per username in any case, retiring a renamed account's", async () => {
    const name = uniqueName();
    const renamedAccount = `x-${randomBytes(6).toString('hex')}`;
    const renamed = await cards.replace(
      newCard({ xUserId: renamedAccount, xUsername: name }),
    );
    expect((await cards.findActiveByUsername(name.toUpperCase()))?.id).toBe(
      renamed.id,
    );
    // Someone else now has the handle: their card takes it, the old holder's goes.
    const taker = await cards.replace(
      newCard({ xUsername: name.toUpperCase() }),
    );
    expect((await cards.findActiveByUsername(name))?.id).toBe(taker.id);
    expect(await cards.findActiveByXUser(renamedAccount)).toBeUndefined();
    await expect(
      client`INSERT INTO x_cards (id, x_user_id, x_username, x_name, picks, posts_read)
        VALUES (${randomBytes(9).toString('base64url')}, 'x-direct', ${name}, 'n', '[]', 0)`,
    ).rejects.toThrow();
  });

  it("shows the new handle on an account's card when it was renamed", async () => {
    const xUserId = `x-${randomBytes(6).toString('hex')}`;
    const card = await cards.replace(newCard({ xUserId }));
    const newName = uniqueName();
    const holderAccount = `x-${randomBytes(6).toString('hex')}`;
    await cards.replace(
      newCard({ xUserId: holderAccount, xUsername: newName }),
    );
    const renamed = await cards.rename(xUserId, {
      xUsername: newName,
      xName: 'New Name',
      avatarUrl: null,
    });
    expect(renamed).toMatchObject({
      id: card.id,
      xUsername: newName,
      xName: 'New Name',
      avatarUrl: null,
      createdAt: card.createdAt,
    });
    expect((await cards.findActiveByUsername(newName))?.id).toBe(card.id);
    expect(await cards.findActiveByXUser(holderAccount)).toBeUndefined();
    expect(
      await cards.rename('x-nobody', {
        xUsername: uniqueName(),
        xName: 'n',
        avatarUrl: null,
      }),
    ).toBeUndefined();
  });

  it("never treats an interests card as the handle's card", async () => {
    const since = new Date(Date.now() - 1000);
    const name = uniqueName();
    const before = await reports.report(since);
    const first = await cards.insertInterests(newInterests(name));
    const second = await cards.insertInterests(newInterests(name));
    expect(first).toMatchObject({
      source: 'interests',
      xUserId: null,
      referredBy: null,
    });
    expect(await cards.findActiveByUsername(name)).toBeUndefined();
    // A posts card for the handle neither replaces nor is blocked by them.
    const posts = await cards.replace(newCard({ xUsername: name }));
    expect((await cards.findActiveByUsername(name))?.id).toBe(posts.id);
    expect((await cards.findLive(first.id))?.id).toBe(first.id);
    expect((await cards.findLive(second.id))?.id).toBe(second.id);
    const after = await reports.report(since);
    expect(after.fromInterests - before.fromInterests).toBe(2);
    expect(after.cards - before.cards).toBe(3);
  });

  it('requires an X account on posts cards and none on interests cards', async () => {
    const id = () => randomBytes(9).toString('base64url');
    await expect(
      client`INSERT INTO x_cards (id, x_username, x_name, picks, posts_read, source)
        VALUES (${id()}, 'n', 'n', '[]', 0, 'posts')`,
    ).rejects.toThrow(/x_cards_x_user_for_posts/);
    await expect(
      client`INSERT INTO x_cards (id, x_user_id, x_username, x_name, picks, posts_read, source)
        VALUES (${id()}, 'x-1', 'n', 'n', '[]', 0, 'interests')`,
    ).rejects.toThrow(/x_cards_x_user_for_posts/);
  });
});

import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import type { Database } from '../database/database.provider';
import type { AppEnv } from '../config/env.schema';
import { XCreditMonitor } from './x-card.credits';
import { XCardRepository, type NewXCardRow } from './x-card.repository';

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
    expect(await cards.findActive(first.id)).toMatchObject({
      id: first.id,
      xUsername: 'alice',
      picks: [{ ticker: 'SBUX', posts: 3 }],
    });
  });

  it('keeps one active card per X account and scrubs the one it replaces', async () => {
    const xUserId = `x-${randomBytes(6).toString('hex')}`;
    const old = await cards.replace(newCard({ xUserId }));
    const fresh = await cards.replace(newCard({ xUserId }));
    expect(await cards.findActive(old.id)).toBeUndefined();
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

  it('deletes only the owner’s card and still counts it toward the daily budget', async () => {
    const since = new Date(Date.now() - 1000);
    const before = await cards.countSince(since);
    const card = await cards.replace(newCard());
    expect(await cards.deleteOwned(card.id, 'did:privy:mallory')).toBe(false);
    expect(await cards.deleteOwned(card.id, 'did:privy:alice')).toBe(true);
    expect(await cards.deleteOwned(card.id, 'did:privy:alice')).toBe(false);
    expect(await cards.findActive(card.id)).toBeUndefined();
    expect(await cards.countSince(since)).toBe(before + 1);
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

  it('estimates X spend and sends each credit alert once', async () => {
    await client`DELETE FROM x_api_reads`;
    await client`DELETE FROM x_card_alerts`;
    const sent: string[] = [];
    const monitor = new XCreditMonitor(
      db,
      {
        sendEmail: (email: { subject: string }) => {
          sent.push(email.subject);
          return Promise.resolve({});
        },
      },
      {
        X_CARD_CREDITS_USD: 1,
        X_CARD_ALERT_EMAIL: 'ops@example.test',
      } as AppEnv,
    );
    await monitor.record(1, 30); // $0.16
    expect(sent).toEqual([]);
    await monitor.record(1, 70); // $0.36 more: $0.52 in all
    expect(sent).toEqual(['Oren X cards: 50% of X credits used']);
    await monitor.record(1, 60); // $0.31 more: $0.83
    await monitor.record(0, 2);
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
});

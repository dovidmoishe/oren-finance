import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { ScheduledJobs } from '../common/jobs/scheduled-jobs';
import type { Database } from '../database/database.provider';
import type { ClientIdentity } from './client-identity';
import type {
  ClientLimitBucket,
  ClientLimitBucketKind,
} from './client-limit.buckets';
import { ClientLimitRepository } from './client-limit.repository';
import { ClientLimiter } from './client-limiter';

const url = process.env.MCP_TEST_POSTGRES_URL;
const databaseSuite = url ? describe : describe.skip;

const SECRET = 'test-client-limit-secret-0123456789abcdef';
const WINDOW = 60_000;

/** A fresh `<kind>:<hex>` key, so tests never share buckets. */
const key = (kind: string) => `${kind}:${randomBytes(32).toString('hex')}`;
const bucket = (
  limit: number,
  kind: ClientLimitBucketKind = 'net',
): ClientLimitBucket => ({
  kind,
  key: key(kind),
  limit,
});
const identity = (): ClientIdentity => ({
  network: randomBytes(32).toString('hex'),
  device: randomBytes(32).toString('hex'),
  fingerprint: randomBytes(32).toString('hex'),
  agent: randomBytes(32).toString('hex'),
});

databaseSuite('client limiter in Postgres', () => {
  let client: ReturnType<typeof postgres>;
  let repository: ClientLimitRepository;
  let limiter: ClientLimiter;

  const rowsFor = async (keys: string[]) =>
    client<{ id: number; key: string }[]>`
      select id, key from client_limit_hits where key = any(${keys}) order by id`;

  beforeAll(async () => {
    const target = new URL(url!);
    if (
      !['localhost', '127.0.0.1'].includes(target.hostname) ||
      target.pathname !== '/oren_mcp_test'
    )
      throw new Error(
        'Client limiter tests require the disposable local oren_mcp_test database',
      );
    client = postgres(url!, { max: 12 });
    const db = drizzle(client) as unknown as Database;
    await migrate(db, { migrationsFolder: resolve('lib/db/migrations') });
    repository = new ClientLimitRepository(db);
    limiter = new ClientLimiter(
      { CLIENT_LIMIT_SECRET: SECRET },
      repository,
      new ScheduledJobs(),
    );
  }, 90_000);

  afterAll(async () => {
    await client?.end({ timeout: 5 });
  });

  it('admits exactly L of N concurrent takes', async () => {
    const shared = bucket(5);
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        repository.take({
          action: 'x-card-read',
          buckets: [shared],
          windowMs: WINDOW,
        }),
      ),
    );
    expect(results.filter((result) => result.ok)).toHaveLength(5);
    expect(results.filter((result) => !result.ok)).toHaveLength(15);
    expect(await rowsFor([shared.key])).toHaveLength(5);
  });

  it('admits exactly the per-device limit through the service under concurrency', async () => {
    const who = identity();
    const results = await Promise.all(
      Array.from({ length: 10 }, () => limiter.take('x-card-read', who)),
    );
    // x-card-read allows 3 per device.
    expect(results.filter((result) => result.ok)).toHaveLength(3);
    for (const result of results.filter((r) => !r.ok))
      expect(result).toMatchObject({ ok: false });
  });

  it('refuses when any one bucket is full and records nothing for the others', async () => {
    const roomy = bucket(10);
    const tight = bucket(1, 'dev');
    const action = 'x-card-interests';
    const first = await repository.take({
      action,
      buckets: [roomy, tight],
      windowMs: WINDOW,
    });
    expect(first.ok).toBe(true);
    const second = await repository.take({
      action,
      buckets: [roomy, tight],
      windowMs: WINDOW,
    });
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.retryAfterSeconds).toBeGreaterThan(0);
      expect(second.retryAfterSeconds).toBeLessThanOrEqual(WINDOW / 1000);
    }
    expect(await rowsFor([roomy.key])).toHaveLength(1);
  });

  it('keeps actions apart', async () => {
    const shared = bucket(1);
    for (const action of ['x-card-read', 'x-card-interests'])
      expect(
        (
          await repository.take({
            action,
            buckets: [shared],
            windowMs: WINDOW,
          })
        ).ok,
      ).toBe(true);
  });

  it('release frees exactly the ticket rows', async () => {
    const who = identity();
    const first = await limiter.take('x-card-read', who);
    const second = await limiter.take('x-card-read', who);
    if (!first.ok || !second.ok) throw new Error('expected both takes to pass');
    expect(first.ticket.ids).toHaveLength(4);
    await limiter.release(first.ticket);
    const left = await client<{ id: number }[]>`
      select id from client_limit_hits where id = any(${[...first.ticket.ids, ...second.ticket.ids]})`;
    expect(left.map((row) => row.id).sort()).toEqual(
      [...second.ticket.ids].sort(),
    );
    // A ticket for another action cannot delete these rows.
    await limiter.release({
      action: 'x-card-interests',
      ids: second.ticket.ids,
    });
    expect(
      await client`select id from client_limit_hits where id = any(${second.ticket.ids})`,
    ).toHaveLength(4);
  });

  it('frees a slot once the oldest hit leaves the window', async () => {
    const shared = bucket(2);
    const start = Date.UTC(2026, 11, 10, 12);
    const take = (now: number) =>
      repository.take({
        action: 'x-card-read',
        buckets: [shared],
        windowMs: WINDOW,
        now,
      });
    expect((await take(start)).ok).toBe(true);
    expect((await take(start + 10_000)).ok).toBe(true);
    expect(await take(start + 20_000)).toEqual({
      ok: false,
      retryAfterSeconds: 40,
      kind: 'net',
    });
    expect((await take(start + WINDOW)).ok).toBe(true);
    expect(await take(start + WINDOW + 1)).toMatchObject({ ok: false });
  });

  it('prunes rows older than the longest window only', async () => {
    const old = bucket(5);
    const fresh = bucket(5);
    const now = Date.now();
    await repository.take({
      action: 'x-card-read',
      buckets: [old],
      windowMs: WINDOW,
      now: now - 25 * 60 * 60_000,
    });
    await repository.take({
      action: 'x-card-read',
      buckets: [fresh],
      windowMs: WINDOW,
      now: now - 23 * 60 * 60_000,
    });
    expect(await limiter.prune(now)).toBeGreaterThanOrEqual(1);
    expect(await rowsFor([old.key])).toHaveLength(0);
    expect(await rowsFor([fresh.key])).toHaveLength(1);
  });

  it('refuses raw values at the table level', async () => {
    await expect(
      client`insert into client_limit_hits (action, key) values ('x-card-read', 'net:203.0.113.7')`,
    ).rejects.toThrow(/check constraint/);
  });
});

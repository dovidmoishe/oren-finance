import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import type { Database } from '../database/database.provider';
import { XCardReportRepository } from './x-card-report.repository';
import {
  XCardOptedOutError,
  XCardRepository,
  type NewPostsCard,
} from './x-card.repository';
import { XCardWallRepository } from './x-card-wall.repository';
import { WALL_PAGE_SIZE, XCardWallService } from './x-card-wall.service';

const url = process.env.MCP_TEST_POSTGRES_URL;
const databaseSuite = url ? describe : describe.skip;

/** A username no other test uses (X allows 15 characters). */
const uniqueName = () => `w${randomBytes(6).toString('hex')}`;
const newId = () => randomBytes(9).toString('base64url');

function newCard(overrides: Partial<NewPostsCard> = {}): NewPostsCard {
  return {
    id: newId(),
    createdBy: null,
    xUserId: `x-${randomBytes(6).toString('hex')}`,
    xUsername: uniqueName(),
    xName: 'Wall Card',
    avatarUrl: null,
    label: 'Coffee-fuelled builder',
    picks: [{ assetId: 'sbux', ticker: 'SBUX', name: 'Starbucks', posts: 3 }],
    postsRead: 30,
    ...overrides,
  };
}

function newInterests(xUsername: string) {
  return {
    id: newId(),
    createdBy: null,
    xUsername,
    xName: xUsername,
    avatarUrl: null,
    label: 'Into AI, coffee and gaming',
    picks: [{ assetId: 'sbux', ticker: 'SBUX', name: 'Starbucks', posts: 0 }],
    postsRead: 0,
  };
}

databaseSuite('X card wall and opt-outs in Postgres', () => {
  let client: ReturnType<typeof postgres>;
  let db: Database;
  let cards: XCardRepository;
  let wallRepo: XCardWallRepository;

  beforeAll(async () => {
    const target = new URL(url!);
    if (
      !['localhost', '127.0.0.1'].includes(target.hostname) ||
      target.pathname !== '/oren_mcp_test'
    )
      throw new Error(
        'X card tests require the disposable local oren_mcp_test database',
      );
    client = postgres(url!, { max: 8 });
    db = drizzle(client) as unknown as Database;
    await migrate(db, { migrationsFolder: resolve('lib/db/migrations') });
    cards = new XCardRepository(db);
    wallRepo = new XCardWallRepository(db);
  }, 90_000);

  afterAll(async () => {
    await client?.end({ timeout: 5 });
  });

  /** Every page of the wall, from a fresh service (no cached total). */
  async function wholeWall() {
    const service = new XCardWallService(wallRepo);
    const pages = [await service.page()];
    while (pages[pages.length - 1].next)
      pages.push(await service.page(pages[pages.length - 1].next));
    return pages;
  }

  it('lists active posts cards newest first in pages of 24, with the total', async () => {
    const before = await new XCardWallService(wallRepo).page();
    const made = [];
    for (let i = 0; i < WALL_PAGE_SIZE + 3; i++)
      made.push(await cards.replace(newCard()));
    const interests = await cards.insertInterests(newInterests(uniqueName()));
    // Replaced: the old card is deleted and leaves the wall.
    const replaced = await cards.replace(newCard());
    const current = await cards.replace(
      newCard({ xUserId: replaced.xUserId!, xUsername: replaced.xUsername }),
    );

    const pages = await wholeWall();
    const ids = pages.flatMap((page) => page.cards.map((card) => card.id));
    const numbers = pages.flatMap((page) =>
      page.cards.map((card) => card.number),
    );
    expect(pages[0].total).toBe(before.total + made.length + 1);
    expect(ids).toHaveLength(pages[0].total);
    expect(numbers).toEqual([...numbers].sort((a, b) => b - a));
    for (const page of pages.slice(0, -1))
      expect(page.cards).toHaveLength(WALL_PAGE_SIZE);
    expect(pages[pages.length - 1]).not.toHaveProperty('next');
    expect(pages.length).toBeGreaterThanOrEqual(2);
    for (const card of made) expect(ids).toContain(card.id);
    expect(ids).toContain(current.id);
    expect(ids).not.toContain(replaced.id);
    expect(ids).not.toContain(interests.id);
    expect(pages[0].cards.every((card) => card.source === 'posts')).toBe(true);
  });

  it('opts a handle out: deletes its posts and interests cards in any case, and blocks new ones', async () => {
    const name = uniqueName();
    const shown = name.toUpperCase();
    const posts = await cards.replace(newCard({ xUsername: shown }));
    const interests = await cards.insertInterests(newInterests(name));
    const other = await cards.replace(newCard());
    const reports = new XCardReportRepository(db);
    const since = new Date(Date.now() - 60_000);
    const reportBefore = await reports.report(since);

    expect(await cards.isOptedOut(name)).toBe(false);
    await expect(cards.optOut(shown)).resolves.toEqual({
      cards: 2,
      xUserIds: [posts.xUserId],
    });
    expect(await cards.isOptedOut(uniqueName(), posts.xUserId!)).toBe(true);
    // Again is fine and removes nothing more.
    await expect(cards.optOut(name)).resolves.toEqual({
      cards: 0,
      xUserIds: [],
    });
    expect(await cards.isOptedOut(shown)).toBe(true);
    expect(await cards.findLive(posts.id)).toBeUndefined();
    expect(await cards.findLive(interests.id)).toBeUndefined();
    expect(await cards.findActiveByUsername(name)).toBeUndefined();
    expect(await cards.findLive(other.id)).toMatchObject({ id: other.id });
    const [stored] = await client<{ deleted: boolean; username: string }[]>`
      select deleted_at is not null as deleted, x_username as username
      from x_cards where id = ${posts.id}`;
    expect(stored).toEqual({ deleted: true, username: '' });

    const ids = (await wholeWall()).flatMap((page) =>
      page.cards.map((card) => card.id),
    );
    expect(ids).not.toContain(posts.id);
    expect(ids).toContain(other.id);

    // No card can be stored or renamed under it again, by any account.
    await expect(
      cards.replace(newCard({ xUsername: name })),
    ).rejects.toBeInstanceOf(XCardOptedOutError);
    await expect(
      cards.replace(newCard({ xUserId: posts.xUserId!, xUsername: shown })),
    ).rejects.toBeInstanceOf(XCardOptedOutError);
    await expect(
      cards.insertInterests(newInterests(shown)),
    ).rejects.toBeInstanceOf(XCardOptedOutError);
    await expect(
      cards.rename(other.xUserId!, {
        xUsername: name,
        xName: 'Taken',
        avatarUrl: null,
      }),
    ).rejects.toBeInstanceOf(XCardOptedOutError);
    expect(await cards.findLive(other.id)).toMatchObject({
      xUsername: other.xUsername,
    });

    // The opt-out follows the account: no card under a new handle either.
    await expect(
      cards.replace(
        newCard({ xUserId: posts.xUserId!, xUsername: uniqueName() }),
      ),
    ).rejects.toBeInstanceOf(XCardOptedOutError);
    expect(await cards.findActiveByXUser(posts.xUserId!)).toBeUndefined();

    const reportAfter = await reports.report(since);
    expect(reportAfter.optOuts.total).toBe(reportBefore.optOuts.total + 1);
    expect(reportAfter.optOuts.inPeriod).toBe(
      reportBefore.optOuts.inPeriod + 1,
    );
    expect(reportAfter.fromInterests).toBe(reportBefore.fromInterests - 1);
    const future = await reports.report(new Date(Date.now() + 60_000));
    expect(future.optOuts.inPeriod).toBe(0);
    expect(future.optOuts.total).toBe(reportAfter.optOuts.total);
  });

  it('follows the account: a renamed account gets no card, and old links never show a newer one', async () => {
    const alice = uniqueName();
    const old = await cards.replace(newCard({ xUsername: alice }));
    const xUserId = old.xUserId!;
    // Before the opt-out the account renames and its card follows it (alice2).
    const alice2 = uniqueName();
    await cards.rename(xUserId, {
      xUsername: alice2,
      xName: 'A',
      avatarUrl: null,
    });
    expect(await cards.findLive(old.id)).toMatchObject({ xUsername: alice2 });
    // Opting out the new handle deletes the account's card and records the account.
    await cards.optOut(alice2);
    expect(await cards.findLive(old.id)).toBeUndefined();
    const alice3 = uniqueName();
    await expect(
      cards.rename(xUserId, { xUsername: alice3, xName: 'A', avatarUrl: null }),
    ).rejects.toBeInstanceOf(XCardOptedOutError);
    await expect(
      cards.replace(newCard({ xUserId, xUsername: alice3 })),
    ).rejects.toBeInstanceOf(XCardOptedOutError);

    // A card of the account stored some other way (say, before this check existed) is
    // never what its old links show, and the next opt-out of any handle deletes it.
    const [{ id: stray }] = await client<{ id: string }[]>`
      insert into x_cards (id, x_user_id, x_username, x_name, picks, posts_read)
      values (${newId()}, ${xUserId}, ${alice3}, 'A', '[]', 0) returning id`;
    expect(await cards.findLive(old.id)).toBeUndefined();
    expect(await cards.findLive(stray)).toBeUndefined();
    const ids = (await wholeWall()).flatMap((page) =>
      page.cards.map((card) => card.id),
    );
    expect(ids).toContain(stray);
    await expect(cards.optOut(uniqueName())).resolves.toEqual({
      cards: 1,
      xUserIds: [xUserId],
    });
    expect(await cards.findActiveByXUser(xUserId)).toBeUndefined();
  });

  it('never leaves an opted-out account with a card when its opt-out races a card under a new handle', async () => {
    const accounts = await Promise.all(
      Array.from({ length: 10 }, () => cards.replace(newCard())),
    );
    await Promise.allSettled(
      accounts.flatMap((card) => [
        cards.replace(
          newCard({ xUserId: card.xUserId!, xUsername: uniqueName() }),
        ),
        cards.optOut(card.xUsername),
      ]),
    );
    // Either order is fine: the opt-out first (the new card is refused), or the new
    // card first (it replaced the old one, so the old handle no longer names the
    // account; see `XCardRepository.optOut`). Never both an opted-out account and a card.
    const [{ both }] = await client<{ both: number }[]>`
      select count(*)::int as both from x_cards c
      join x_card_optout_accounts o on o.x_user_id = c.x_user_id
      where c.deleted_at is null
        and c.x_user_id = any(${accounts.map((card) => card.xUserId!)})`;
    expect(both).toBe(0);
  });

  it('never ends with an active card when an opt-out races the card being stored', async () => {
    const names = Array.from({ length: 20 }, uniqueName);
    await Promise.allSettled(
      names.flatMap((name, i) => {
        const store =
          i % 2
            ? cards.replace(newCard({ xUsername: name }))
            : cards.insertInterests(newInterests(name));
        return [store, cards.optOut(name)];
      }),
    );
    const [{ active }] = await client<{ active: number }[]>`
      select count(*)::int as active from x_cards
      where deleted_at is null and lower(x_username) = any(${names})`;
    expect(active).toBe(0);
  });

  it('keeps only lowercased X usernames in the opt-out list', async () => {
    for (const value of ['Dave', 'has space', 'a'.repeat(16), ''])
      await expect(
        db.execute(
          sql`insert into x_card_optouts (username_lower) values (${value})`,
        ),
      ).rejects.toThrow();
  });

  it('still allows only one active posts card per handle and per X account', async () => {
    const first = await cards.replace(newCard());
    await expect(
      client`insert into x_cards (id, x_user_id, x_username, x_name, picks, posts_read)
        values (${newId()}, ${'x-other'}, ${first.xUsername.toUpperCase()}, 'x', '[]', 0)`,
    ).rejects.toThrow(/x_cards_active_username_idx/);
    await expect(
      client`insert into x_cards (id, x_user_id, x_username, x_name, picks, posts_read)
        values (${newId()}, ${first.xUserId}, ${uniqueName()}, 'x', '[]', 0)`,
    ).rejects.toThrow(/x_cards_active_x_user_idx/);
  });
});

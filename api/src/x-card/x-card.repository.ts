import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  count,
  desc,
  eq,
  gte,
  isNotNull,
  isNull,
  ne,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { XCardAction } from '../../types/x-card';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { xCardAccounts, xCards } from '../database/schema';

export type XCardRow = typeof xCards.$inferSelect;
export type NewXCardRow = typeof xCards.$inferInsert;
/** A posts card to store: read from X, so it has the X account's id. */
export type NewPostsCard = Omit<NewXCardRow, 'source' | 'xUserId'> & {
  xUserId: string;
};
/** An interests card to store: no X account, no referral. */
export type NewInterestsCard = Omit<
  NewXCardRow,
  'source' | 'xUserId' | 'referredBy'
>;
/** What X shows for an account now: stored on its card when the handle changed. */
export interface XIdentity {
  xUsername: string;
  xName: string;
  avatarUrl: string | null;
}

/** The X account's active card, joined against an old card id. */
const current = alias(xCards, 'current_card');

function isUniqueViolation(error: unknown): boolean {
  const { code, cause } = error as { code?: string; cause?: { code?: string } };
  return code === '23505' || cause?.code === '23505';
}

/** Active posts cards: the handle's card, one per X account and per username. */
function activePosts() {
  return and(isNull(xCards.deletedAt), eq(xCards.source, 'posts'));
}

/** An active posts card holding `username` (any case). */
function holdsUsername(username: string) {
  return and(
    activePosts(),
    sql`lower(${xCards.xUsername}) = ${username.toLowerCase()}`,
  );
}

/**
 * A replaced card keeps only its id, creator, X account id and dates, so old links
 * resolve to the account's current card.
 */
function scrubbed() {
  return {
    deletedAt: new Date(),
    xUsername: '',
    xName: '',
    avatarUrl: null,
    label: null,
    picks: [],
    // The basket reasons describe the posts, so they go with the picks.
    basket: null,
  };
}

/** The database or an open transaction. */
type Executor = Pick<Database, 'update'>;

/**
 * Retires another X account's active card that still shows `username`: that account
 * renamed and someone else took the handle. Its links resolve again once the account
 * makes a new card.
 */
async function releaseUsername(
  tx: Executor,
  username: string,
  xUserId: string,
): Promise<void> {
  await tx
    .update(xCards)
    .set(scrubbed())
    .where(and(holdsUsername(username), ne(xCards.xUserId, xUserId)));
}

@Injectable()
export class XCardRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /** The handle's active posts card, by username in any case. */
  async findActiveByUsername(username: string): Promise<XCardRow | undefined> {
    const [row] = await this.db
      .select()
      .from(xCards)
      .where(holdsUsername(username))
      .limit(1);
    return row;
  }

  /** The X account's active posts card. */
  async findActiveByXUser(xUserId: string): Promise<XCardRow | undefined> {
    const [row] = await this.db
      .select()
      .from(xCards)
      .where(and(eq(xCards.xUserId, xUserId), activePosts()))
      .orderBy(desc(xCards.createdAt))
      .limit(1);
    return row;
  }

  /**
   * Replaces the X account's active posts card in one transaction. When two requests
   * race, the unique indexes keep one card and the loser reads the winner's.
   * `referredBy` is kept only on the X account's first posts card ever, so a referral
   * counts once per account however often its card is refreshed.
   */
  async replace(row: NewPostsCard): Promise<XCardRow> {
    try {
      return await this.db.transaction(async (tx) => {
        const first = await tx
          .insert(xCardAccounts)
          .values({ xUserId: row.xUserId })
          .onConflictDoNothing()
          .returning({ xUserId: xCardAccounts.xUserId });
        const card = first.length ? row : { ...row, referredBy: null };
        // The replaced card keeps its X account id, so its shared link and referrals
        // follow the account to the new card (see `findLive`).
        await tx
          .update(xCards)
          .set(scrubbed())
          .where(and(eq(xCards.xUserId, row.xUserId), activePosts()));
        await releaseUsername(tx, row.xUsername, row.xUserId);
        const [created] = await tx
          .insert(xCards)
          .values({ ...card, source: 'posts' })
          .returning();
        return created;
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const existing = await this.findActiveByXUser(row.xUserId);
      if (existing) return existing;
      throw error;
    }
  }

  /**
   * Shows the X account's current username, name and picture on its active posts
   * card (the handle was renamed). Returns the updated card, or undefined when the
   * account has none.
   */
  async rename(
    xUserId: string,
    identity: XIdentity,
  ): Promise<XCardRow | undefined> {
    return this.db.transaction(async (tx) => {
      await releaseUsername(tx, identity.xUsername, xUserId);
      const [row] = await tx
        .update(xCards)
        .set(identity)
        .where(and(eq(xCards.xUserId, xUserId), activePosts()))
        .returning();
      return row;
    });
  }

  /** Stores an interests card. It is never replaced and never earns a referral. */
  async insertInterests(row: NewInterestsCard): Promise<XCardRow> {
    const [created] = await this.db
      .insert(xCards)
      .values({ ...row, source: 'interests', xUserId: null, referredBy: null })
      .returning();
    return created;
  }

  /**
   * The card a link shows: an interests card itself; for a posts card, the X
   * account's current card (the card itself while active, or the card that replaced
   * it). Undefined when there is none.
   */
  async findLive(id: string): Promise<XCardRow | undefined> {
    const [row] = await this.db
      .select({ card: xCards, current })
      .from(xCards)
      .leftJoin(
        current,
        and(
          eq(current.xUserId, xCards.xUserId),
          isNull(current.deletedAt),
          eq(current.source, 'posts'),
        ),
      )
      .where(eq(xCards.id, id))
      .limit(1);
    if (!row) return undefined;
    if (row.card.source === 'interests')
      return row.card.deletedAt ? undefined : row.card;
    return row.current ?? undefined;
  }

  /** Counts a share button click on an active card. Returns false for an unknown card. */
  async recordAction(id: string, action: XCardAction): Promise<boolean> {
    const column = {
      post: xCards.postClicks,
      share: xCards.shareClicks,
      download: xCards.downloads,
      copy: xCards.linkCopies,
    }[action];
    const rows = await this.db
      .update(xCards)
      .set({ [ACTION_FIELD[action]]: sql`${column} + 1` })
      .where(and(eq(xCards.id, id), isNull(xCards.deletedAt)))
      .returning({ id: xCards.id });
    return rows.length > 0;
  }

  /**
   * Aggregate campaign numbers for the admin report. No account ids leave this method.
   * `fromPosts` counts X accounts whose current posts card was made in the window, so
   * refreshing a card never adds to it; `fromInterests` counts interests cards (they
   * are never replaced); `cards` is both. `referred` counts referred X accounts:
   * `replace` keeps `referred_by` only on an account's first posts card ever.
   */
  async report(since: Date) {
    const [totals] = await this.db
      .select({
        cards: cardsMade(),
        fromPosts: cardsMade('posts'),
        fromInterests: cardsMade('interests'),
        referred:
          sql<number>`count(*) filter (where ${xCards.referredBy} is not null)`.mapWith(
            Number,
          ),
        postClicks: sql<number>`coalesce(sum(${xCards.postClicks}), 0)`.mapWith(
          Number,
        ),
        shareClicks:
          sql<number>`coalesce(sum(${xCards.shareClicks}), 0)`.mapWith(Number),
        downloads: sql<number>`coalesce(sum(${xCards.downloads}), 0)`.mapWith(
          Number,
        ),
        linkCopies: sql<number>`coalesce(sum(${xCards.linkCopies}), 0)`.mapWith(
          Number,
        ),
        sharedCards:
          sql<number>`count(*) filter (where ${xCards.postClicks} + ${xCards.shareClicks} + ${xCards.downloads} + ${xCards.linkCopies} > 0)`.mapWith(
            Number,
          ),
      })
      .from(xCards)
      .where(gte(xCards.createdAt, since));
    const day = sql<string>`to_char(${xCards.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;
    const byDay = await this.db
      .select({
        day,
        cards: cardsMade(),
        referred:
          sql<number>`count(*) filter (where ${xCards.referredBy} is not null)`.mapWith(
            Number,
          ),
      })
      .from(xCards)
      .where(gte(xCards.createdAt, since))
      .groupBy(day)
      .orderBy(day);
    const referrals = this.db
      .select({ referredBy: xCards.referredBy, cards: count().as('cards') })
      .from(xCards)
      .where(and(isNotNull(xCards.referredBy), gte(xCards.createdAt, since)))
      .groupBy(xCards.referredBy)
      .as('referrals');
    // Referrals made through a card that was later replaced count for the account's
    // current card. Only posts cards earn referrals.
    const referred = sql<number>`sum(${referrals.cards})`.mapWith(Number);
    const topReferrers = await this.db
      .select({
        id: current.id,
        username: current.xUsername,
        cards: referred,
      })
      .from(referrals)
      .innerJoin(xCards, eq(xCards.id, referrals.referredBy))
      .innerJoin(
        current,
        and(
          eq(current.xUserId, xCards.xUserId),
          isNull(current.deletedAt),
          eq(current.source, 'posts'),
        ),
      )
      .groupBy(current.id, current.xUsername)
      .orderBy(desc(referred))
      .limit(10);
    return { ...totals, byDay, topReferrers };
  }
}

/**
 * Cards among the rows that are still shown: current posts cards (one per X account)
 * and interests cards, or only those of `source`.
 */
function cardsMade(source?: 'posts' | 'interests') {
  const posts = sql`${xCards.source} = 'posts' and ${xCards.deletedAt} is null`;
  const interests = sql`${xCards.source} = 'interests'`;
  const where: SQL =
    source === 'posts'
      ? posts
      : source === 'interests'
        ? interests
        : sql`(${posts}) or (${interests})`;
  return sql<number>`count(*) filter (where ${where})`.mapWith(Number);
}

const ACTION_FIELD = {
  post: 'postClicks',
  share: 'shareClicks',
  download: 'downloads',
  copy: 'linkCopies',
} as const;

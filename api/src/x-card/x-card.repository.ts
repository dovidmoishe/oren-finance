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
  or,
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

/**
 * `x_user_id` of a card its owner deleted. A replaced card keeps its X account id so
 * old links resolve to the account's current card; a deleted one must not.
 */
const DELETED_X_USER = '';
/** The X account's active card, joined against an old card id. */
const current = alias(xCards, 'current_card');

function isUniqueViolation(error: unknown): boolean {
  const { code, cause } = error as { code?: string; cause?: { code?: string } };
  return code === '23505' || cause?.code === '23505';
}

/**
 * A deleted or replaced card keeps only its id, owner, X account id and dates (for the
 * daily budget count and to resolve old links). Owner deletes also clear the X id.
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

@Injectable()
export class XCardRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async findActiveByXUser(xUserId: string): Promise<XCardRow | undefined> {
    const [row] = await this.db
      .select()
      .from(xCards)
      .where(and(eq(xCards.xUserId, xUserId), isNull(xCards.deletedAt)))
      .orderBy(desc(xCards.createdAt))
      .limit(1);
    return row;
  }

  /**
   * Replaces the X account's active card in one transaction. When two requests race,
   * the unique index keeps one card and the loser reads the winner's. `referredBy` is
   * kept only on the X account's first card ever, so a referral counts once per
   * account however often it deletes, remakes or replaces its card.
   */
  async replace(row: NewXCardRow): Promise<XCardRow> {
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
          .where(
            and(eq(xCards.xUserId, row.xUserId), isNull(xCards.deletedAt)),
          );
        const [created] = await tx.insert(xCards).values(card).returning();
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
   * The X account's current card for a card id: the card itself while it is active, or
   * the card that replaced it. A card its owner deleted resolves to nothing.
   */
  async findLive(id: string): Promise<XCardRow | undefined> {
    const [row] = await this.db
      .select({ card: current })
      .from(xCards)
      .innerJoin(
        current,
        and(eq(current.xUserId, xCards.xUserId), isNull(current.deletedAt)),
      )
      .where(and(eq(xCards.id, id), ne(xCards.xUserId, DELETED_X_USER)))
      .limit(1);
    return row?.card;
  }

  /** The X account a card id (current or replaced) belongs to; none once deleted. */
  async findXUserOf(id: string): Promise<string | undefined> {
    const [row] = await this.db
      .select({ xUserId: xCards.xUserId })
      .from(xCards)
      .where(and(eq(xCards.id, id), ne(xCards.xUserId, DELETED_X_USER)))
      .limit(1);
    return row?.xUserId;
  }

  /**
   * Soft-deletes the X account's current card, found by its id or a replaced card's,
   * when the caller owns it: they made it (`privyUserId`) or it belongs to the X
   * account linked to their session (`xUserId`, which may have moved to them from
   * another Oren account). Its X account id is cleared on it and every card it
   * replaced, so none of their links lead anywhere. Returns the deleted card's X user
   * id, or undefined when there was no such card.
   */
  async deleteOwned(
    id: string,
    owner: { privyUserId: string; xUserId?: string },
  ): Promise<string | undefined> {
    return this.db.transaction(async (tx) => {
      const [asked] = await tx
        .select({ xUserId: xCards.xUserId })
        .from(xCards)
        .where(and(eq(xCards.id, id), ne(xCards.xUserId, DELETED_X_USER)))
        .limit(1);
      if (!asked) return undefined;
      const ownedBy = owner.xUserId
        ? or(
            eq(xCards.privyUserId, owner.privyUserId),
            eq(xCards.xUserId, owner.xUserId),
          )
        : eq(xCards.privyUserId, owner.privyUserId);
      const [card] = await tx
        .select({ id: xCards.id, xUserId: xCards.xUserId })
        .from(xCards)
        .where(
          and(
            eq(xCards.xUserId, asked.xUserId),
            isNull(xCards.deletedAt),
            ownedBy,
          ),
        )
        .for('update')
        .limit(1);
      if (!card) return undefined;
      await tx
        .update(xCards)
        .set({ ...scrubbed(), xUserId: DELETED_X_USER })
        .where(eq(xCards.id, card.id));
      await tx
        .update(xCards)
        .set({ xUserId: DELETED_X_USER })
        .where(
          and(eq(xCards.xUserId, card.xUserId), isNotNull(xCards.deletedAt)),
        );
      return card.xUserId;
    });
  }

  /**
   * Interests cards made since `since` by the Oren account or for the X account,
   * deleted and replaced ones included.
   */
  async countInterestCardsSince(
    owner: { privyUserId: string; xUserId: string },
    since: Date,
  ): Promise<number> {
    const [row] = await this.db
      .select({ cards: count() })
      .from(xCards)
      .where(
        and(
          eq(xCards.source, 'interests'),
          or(
            eq(xCards.privyUserId, owner.privyUserId),
            eq(xCards.xUserId, owner.xUserId),
          ),
          gte(xCards.createdAt, since),
        ),
      );
    return row?.cards ?? 0;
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
   * `cards` (and its split by source) counts X accounts whose current card was made in
   * the window, so replacing or deleting and remaking a card never adds to it;
   * `deleted` counts Oren accounts that deleted a card. `referred` counts referred X
   * accounts: `replace` keeps `referred_by` only on an account's first card ever.
   */
  async report(since: Date) {
    const [totals] = await this.db
      .select({
        cards: liveAccounts(),
        fromPosts: liveAccounts(sql`${xCards.source} = 'posts'`),
        fromInterests: liveAccounts(sql`${xCards.source} = 'interests'`),
        deleted:
          sql<number>`count(distinct ${xCards.privyUserId}) filter (where ${xCards.xUserId} = ${DELETED_X_USER})`.mapWith(
            Number,
          ),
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
        cards: liveAccounts(),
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
    // current card; a card its owner deleted drops out.
    const referred = sql<number>`sum(${referrals.cards})`.mapWith(Number);
    const topReferrers = await this.db
      .select({
        id: current.id,
        username: current.xUsername,
        cards: referred,
      })
      .from(referrals)
      .innerJoin(
        xCards,
        and(
          eq(xCards.id, referrals.referredBy),
          ne(xCards.xUserId, DELETED_X_USER),
        ),
      )
      .innerJoin(
        current,
        and(eq(current.xUserId, xCards.xUserId), isNull(current.deletedAt)),
      )
      .groupBy(current.id, current.xUsername)
      .orderBy(desc(referred))
      .limit(10);
    return { ...totals, byDay, topReferrers };
  }
}

/** X accounts with a current (not replaced or deleted) card among the rows, matching `where`. */
function liveAccounts(where?: SQL) {
  const live = sql`${xCards.deletedAt} is null`;
  return sql<number>`count(distinct ${xCards.xUserId}) filter (where ${where ? sql`${live} and ${where}` : live})`.mapWith(
    Number,
  );
}

const ACTION_FIELD = {
  post: 'postClicks',
  share: 'shareClicks',
  download: 'downloads',
  copy: 'linkCopies',
} as const;

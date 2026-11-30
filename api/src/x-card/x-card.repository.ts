import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, gte, isNotNull, isNull, sql } from 'drizzle-orm';
import type { XCardAction } from '../../types/x-card';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { xCards } from '../database/schema';

export type XCardRow = typeof xCards.$inferSelect;
export type NewXCardRow = typeof xCards.$inferInsert;

/** A deleted card keeps only its id, owner and dates (for the daily budget count). */
function scrubbed() {
  return {
    deletedAt: new Date(),
    xUsername: '',
    xName: '',
    avatarUrl: null,
    label: null,
    picks: [],
  };
}

@Injectable()
export class XCardRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async findActive(id: string): Promise<XCardRow | undefined> {
    const [row] = await this.db
      .select()
      .from(xCards)
      .where(and(eq(xCards.id, id), isNull(xCards.deletedAt)))
      .limit(1);
    return row;
  }

  async findActiveByXUser(xUserId: string): Promise<XCardRow | undefined> {
    const [row] = await this.db
      .select()
      .from(xCards)
      .where(and(eq(xCards.xUserId, xUserId), isNull(xCards.deletedAt)))
      .orderBy(desc(xCards.createdAt))
      .limit(1);
    return row;
  }

  /** Cards made since `since`, deleted ones included: they were paid for. */
  async countSince(since: Date): Promise<number> {
    const [row] = await this.db
      .select({ total: count() })
      .from(xCards)
      .where(gte(xCards.createdAt, since));
    return Number(row?.total ?? 0);
  }

  /**
   * Replaces the X account's active card in one transaction. When two requests race,
   * the unique index keeps one card and the loser reads the winner's.
   */
  async replace(row: NewXCardRow): Promise<XCardRow> {
    try {
      return await this.db.transaction(async (tx) => {
        await tx
          .update(xCards)
          .set(scrubbed())
          .where(
            and(eq(xCards.xUserId, row.xUserId), isNull(xCards.deletedAt)),
          );
        const [created] = await tx.insert(xCards).values(row).returning();
        return created;
      });
    } catch (error) {
      const existing = await this.findActiveByXUser(row.xUserId);
      if (existing) return existing;
      throw error;
    }
  }

  /** Soft-deletes the card if it belongs to this Oren account. */
  async deleteOwned(id: string, privyUserId: string): Promise<boolean> {
    const rows = await this.db
      .update(xCards)
      .set(scrubbed())
      .where(
        and(
          eq(xCards.id, id),
          eq(xCards.privyUserId, privyUserId),
          isNull(xCards.deletedAt),
        ),
      )
      .returning({ id: xCards.id });
    return rows.length > 0;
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

  /** Aggregate campaign numbers for the admin report. No account ids leave this method. */
  async report(since: Date) {
    const [totals] = await this.db
      .select({
        cards: count(),
        fromPosts:
          sql<number>`count(*) filter (where ${xCards.source} = 'posts')`.mapWith(
            Number,
          ),
        fromInterests:
          sql<number>`count(*) filter (where ${xCards.source} = 'interests')`.mapWith(
            Number,
          ),
        deleted:
          sql<number>`count(*) filter (where ${xCards.deletedAt} is not null)`.mapWith(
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
        cards: count(),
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
    const topReferrers = await this.db
      .select({
        id: xCards.id,
        username: xCards.xUsername,
        cards: referrals.cards,
      })
      .from(referrals)
      .innerJoin(
        xCards,
        and(eq(xCards.id, referrals.referredBy), isNull(xCards.deletedAt)),
      )
      .orderBy(desc(referrals.cards))
      .limit(10);
    return { ...totals, byDay, topReferrers };
  }
}

const ACTION_FIELD = {
  post: 'postClicks',
  share: 'shareClicks',
  download: 'downloads',
  copy: 'linkCopies',
} as const;

import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  count,
  desc,
  eq,
  gte,
  isNotNull,
  isNull,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { xCardOptouts, xCards } from '../database/schema';

/** The X account's active card, joined against the card a referral named. */
const current = alias(xCards, 'current_card');

/** Aggregate X card campaign numbers for the admin report. No account ids or handles of visitors leave it. */
@Injectable()
export class XCardReportRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /**
   * `fromPosts` counts X accounts whose current posts card was made in the window, so
   * refreshing a card never adds to it; `fromInterests` counts interests cards still
   * shown (they are never replaced, only deleted by an opt-out); `cards` is both.
   * `referred` counts referred X accounts: `XCardRepository.replace` keeps
   * `referred_by` only on an account's first posts card ever. `optOuts` counts opted-out
   * handles in all and in the window.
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
    return {
      ...totals,
      byDay,
      topReferrers: await this.topReferrers(since),
      optOuts: await this.optOuts(since),
    };
  }

  /**
   * The ten cards that referred the most X accounts in the window. Referrals made
   * through a card that was later replaced count for the account's current card. Only
   * posts cards earn referrals.
   */
  private topReferrers(since: Date) {
    const referrals = this.db
      .select({ referredBy: xCards.referredBy, cards: count().as('cards') })
      .from(xCards)
      .where(and(isNotNull(xCards.referredBy), gte(xCards.createdAt, since)))
      .groupBy(xCards.referredBy)
      .as('referrals');
    const referred = sql<number>`sum(${referrals.cards})`.mapWith(Number);
    return this.db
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
  }

  /** Opted-out handles: in all, and those that opted out in the window. */
  private async optOuts(since: Date) {
    const [row] = await this.db
      .select({
        total: count(),
        inPeriod:
          sql<number>`count(*) filter (where ${gte(xCardOptouts.createdAt, since)})`.mapWith(
            Number,
          ),
      })
      .from(xCardOptouts);
    return row;
  }
}

/**
 * Cards among the rows that are still shown: current posts cards (one per X account)
 * and interests cards that were not deleted, or only those of `source`.
 */
function cardsMade(source?: 'posts' | 'interests') {
  const posts = sql`${xCards.source} = 'posts' and ${xCards.deletedAt} is null`;
  const interests = sql`${xCards.source} = 'interests' and ${xCards.deletedAt} is null`;
  const where: SQL =
    source === 'posts'
      ? posts
      : source === 'interests'
        ? interests
        : sql`(${posts}) or (${interests})`;
  return sql<number>`count(*) filter (where ${where})`.mapWith(Number);
}

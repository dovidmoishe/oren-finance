import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import { sourcesFor } from '../common/state/transition';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { rewardAwards, rewardWeeks } from '../database/schema';
import type { AwardRow } from './award-view';
import { payoutStates, type RewardPayoutStatus } from './payout-states';
import type { Candidate } from './ranking';
import { rankingQuery } from './ranking.query';

/** How long a settled award stays on the Portfolio card after its deadline. */
const AWARD_HISTORY = sql`now() - interval '12 weeks'`;

/**
 * The API's reads and its one write (a claim). The API's database role can
 * select only the public award columns and update only `status` and
 * `claimed_at`; signing and payouts happen in the isolated worker.
 */
@Injectable()
export class RewardsRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async weekMints(week: Date): Promise<string[] | null> {
    const [row] = await this.db
      .select({ mints: rewardWeeks.mints })
      .from(rewardWeeks)
      .where(eq(rewardWeeks.startsAt, week));
    return row?.mints ?? null;
  }

  async accountProgress(
    week: Date,
    mints: readonly string[],
    userId: string,
  ): Promise<Candidate | null> {
    const rows = await this.db.execute<Candidate>(
      rankingQuery(week, mints, userId),
    );
    return rows[0] ?? null;
  }

  /** Recent awards, plus any claim still being paid however old. */
  recentAwards(userId: string): Promise<AwardRow[]> {
    return this.db
      .select({
        id: rewardAwards.id,
        ticker: rewardAwards.ticker,
        deadline: rewardAwards.deadline,
        status: rewardAwards.status,
        weekPaused: rewardWeeks.paused,
        signature: rewardAwards.signature,
        rawAmount: rewardAwards.rawAmount,
        decimals: rewardAwards.decimals,
      })
      .from(rewardAwards)
      .innerJoin(rewardWeeks, eq(rewardWeeks.startsAt, rewardAwards.week))
      .where(
        and(
          eq(rewardAwards.userId, userId),
          or(
            gte(rewardAwards.deadline, AWARD_HISTORY),
            and(
              ne(rewardAwards.status, 'unclaimed'),
              isNull(rewardAwards.paidAt),
            ),
          ),
        ),
      )
      .orderBy(desc(rewardAwards.week));
  }

  async findOwnedAward(
    id: string,
    userId: string,
  ): Promise<{ wallet: string; status: RewardPayoutStatus } | null> {
    const [row] = await this.db
      .select({ wallet: rewardAwards.wallet, status: rewardAwards.status })
      .from(rewardAwards)
      .where(and(eq(rewardAwards.id, id), eq(rewardAwards.userId, userId)));
    return row ?? null;
  }

  /**
   * unclaimed -> claimed, only for the owner and only before the deadline, in
   * one statement. Returns false when another request claimed it first or the
   * deadline has passed; the caller re-reads to tell which.
   */
  async claim(id: string, userId: string): Promise<boolean> {
    // `transition()` returns every column, which this role may not read; the
    // guard is the same: the update applies only from an allowed source state.
    const claimed = await this.db
      .update(rewardAwards)
      .set({ status: 'claimed', claimedAt: new Date() })
      .where(
        and(
          eq(rewardAwards.id, id),
          inArray(rewardAwards.status, [
            ...sourcesFor(payoutStates, 'claimed', ['unclaimed']),
          ]),
          eq(rewardAwards.userId, userId),
          gt(rewardAwards.deadline, sql`now()`),
        ),
      )
      .returning({ id: rewardAwards.id });
    return claimed.length > 0;
  }
}

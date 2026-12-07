import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from 'drizzle-orm';
import { transition } from '../../common/state/transition';
import type { Database } from '../../database/database.provider';
import {
  rewardAwards,
  rewardClearances,
  rewardReviews,
  rewardWeeks,
} from '../../database/schema';
import {
  ACTIVE_PAYOUT_STATES,
  payoutStates,
  type RewardPayoutStatus,
} from '../payout-states';
import {
  type Candidate,
  meetsThresholds,
  settlementDecision,
  settlementDue,
  SETTLEMENT_GRACE_MS,
  weekEnd,
} from '../ranking';
import { rankingQuery } from '../ranking.query';
import type { PayoutAward, SignedPayout } from './payout-award';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
type Executor = Database | Transaction;

/** Alert key set once the operator has been told about a finalized failure. */
export const CHAIN_FAILURE_ALERT = 'chain-failure';
/** A worker pass skips an award it checked this recently. */
const RECHECK_AFTER = sql`now() - interval '10 seconds'`;
/** Fills this recent set the reference price for the payout cap. */
const REFERENCE_WINDOW = sql`now() - interval '30 days'`;

export class RewardsOperatorError extends Error {
  override name = 'RewardsOperatorError';
}

const payoutColumns = {
  id: rewardAwards.id,
  userId: rewardAwards.userId,
  wallet: rewardAwards.wallet,
  mint: rewardAwards.mint,
  allowedMints: rewardWeeks.mints,
  status: rewardAwards.status,
  alertedIssue: rewardAwards.alertedIssue,
  signedTx: rewardAwards.signedTx,
  signature: rewardAwards.signature,
  rawAmount: rewardAwards.rawAmount,
  expiryHeight: rewardAwards.expiryHeight,
  preparedSlot: rewardAwards.preparedSlot,
};

/**
 * Writes on one locked award inside the payout transaction. Status moves go
 * through `transition`, so a move from the wrong state changes nothing.
 */
export class LockedPayout {
  constructor(
    private readonly tx: Transaction,
    readonly award: PayoutAward,
  ) {}

  private move(
    to: RewardPayoutStatus,
    set: Parameters<
      typeof transition<typeof rewardAwards, RewardPayoutStatus>
    >[1]['set'],
    from?: readonly RewardPayoutStatus[],
  ) {
    return transition(this.tx, {
      table: rewardAwards,
      machine: payoutStates,
      idColumn: rewardAwards.id,
      stateColumn: rewardAwards.status,
      stateKey: 'status',
      id: this.award.id,
      to,
      from,
      set,
    });
  }

  recordSigned(signed: SignedPayout) {
    return this.move('signed', {
      signedTx: signed.bytes,
      signature: signed.signature,
      rawAmount: signed.amount,
      decimals: signed.decimals,
      expiryHeight: signed.height,
      preparedSlot: signed.slot,
      issue: null,
      alertedIssue: null,
    });
  }

  markPaid(fee: number, rent: number) {
    return this.move('paid', {
      paidAt: new Date(),
      networkFeeLamports: sql`${rewardAwards.networkFeeLamports} + ${fee}`,
      rentLamports: rent,
      issue: null,
    });
  }

  markFailed(fee: number) {
    return this.move('failed', {
      issue: 'Finalized transaction failed',
      alertedIssue: null,
      networkFeeLamports: sql`${rewardAwards.networkFeeLamports} + ${fee}`,
    });
  }

  /** signed -> unconfirmed; an award already unconfirmed stays as it is. */
  markUnconfirmed() {
    return this.move('unconfirmed', {}, ['signed']);
  }

  async recordIssue(issue: string) {
    await this.tx
      .update(rewardAwards)
      .set({ issue })
      .where(eq(rewardAwards.id, this.award.id));
  }

  async markAlerted(alertKey: string) {
    await this.tx
      .update(rewardAwards)
      .set({ alertedIssue: alertKey })
      .where(eq(rewardAwards.id, this.award.id));
  }
}

/**
 * The rewards worker's and operator CLI's database access. Uses the worker's
 * own login (REWARDS_DATABASE_URL), never the API's.
 */
export class RewardsWorkerRepository {
  constructor(private readonly db: Database) {}

  async ranking(
    week: Date,
    mints: readonly string[],
    owner?: string,
    db: Executor = this.db,
  ): Promise<Candidate[]> {
    return [...(await db.execute<Candidate>(rankingQuery(week, mints, owner)))];
  }

  /** Creates any missing week from `first` to `current` with today's mint list. */
  async ensureWeeks(first: Date, current: Date, mints: readonly string[]) {
    await this.db.execute(sql`
      insert into reward_weeks(starts_at, mints)
      select monday, string_to_array(${mints.join(',')}, ',')
      from generate_series(${first.toISOString()}::timestamptz, ${current.toISOString()}::timestamptz, interval '168 hours') monday
      on conflict do nothing`);
  }

  async unsettledWeeksBefore(current: Date): Promise<Date[]> {
    const rows = await this.db
      .select({ startsAt: rewardWeeks.startsAt })
      .from(rewardWeeks)
      .where(
        and(isNull(rewardWeeks.settledAt), lt(rewardWeeks.startsAt, current)),
      )
      .orderBy(asc(rewardWeeks.startsAt));
    return rows.map((row) => row.startsAt);
  }

  /**
   * Fixes a closed week's winners and its report in one transaction, holding
   * the week's row lock so concurrent passes settle it once. Returns why it
   * waited, or 'Settled'.
   */
  settle(week: Date, now = Date.now()): Promise<string | undefined> {
    return this.db.transaction(async (tx) => {
      const [campaign] = await tx
        .select()
        .from(rewardWeeks)
        .where(eq(rewardWeeks.startsAt, week))
        .for('update');
      if (!campaign || campaign.settledAt || !settlementDue(week, now)) return;
      const [job] = await tx.execute(sql`
        select id from execution_jobs where kind in ('swap_fill','limit_fill')
          and status <> 'completed' and created_at >= ${week.toISOString()}
          and created_at < ${new Date(weekEnd(week).getTime() + SETTLEMENT_GRACE_MS).toISOString()}
        limit 1`);
      if (job) return 'Waiting for fill reconciliation';
      const report = await this.ranking(week, campaign.mints, undefined, tx);
      const decision = settlementDecision(report);
      if (!decision.settle) return decision.reason;
      if (decision.winners.length)
        await tx.insert(rewardAwards).values(
          decision.winners.map((winner, index) => ({
            week,
            place: index + 1,
            userId: winner.owner,
            wallet: winner.wallet,
            mint: winner.mint,
            ticker: winner.ticker,
            deadline: sql`now() + interval '7 days'`,
          })),
        );
      await tx
        .update(rewardWeeks)
        .set({ settledAt: new Date(), report })
        .where(eq(rewardWeeks.startsAt, week));
      return 'Settled';
    });
  }

  /**
   * Locks the next award the worker should act on and runs `work` inside the
   * same transaction. The row lock covers signing or submission; signed bytes
   * commit in one pass before any broadcast in a later one.
   */
  withNextPayout(
    work: (payout: LockedPayout) => Promise<void>,
  ): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [award] = await tx
        .select(payoutColumns)
        .from(rewardAwards)
        .innerJoin(rewardWeeks, eq(rewardWeeks.startsAt, rewardAwards.week))
        .where(
          and(
            isNotNull(rewardWeeks.settledAt),
            eq(rewardWeeks.paused, false),
            or(
              inArray(rewardAwards.status, [...ACTIVE_PAYOUT_STATES]),
              and(
                eq(rewardAwards.status, 'failed'),
                sql`${rewardAwards.alertedIssue} is distinct from ${CHAIN_FAILURE_ALERT}`,
              ),
            ),
            or(
              isNull(rewardAwards.lastChecked),
              lt(rewardAwards.lastChecked, RECHECK_AFTER),
            ),
          ),
        )
        .orderBy(
          sql`${rewardAwards.lastChecked} nulls first`,
          asc(rewardAwards.claimedAt),
        )
        .limit(1)
        .for('update', { of: rewardAwards, skipLocked: true });
      if (!award) return false;
      await tx
        .update(rewardAwards)
        .set({ lastChecked: new Date() })
        .where(eq(rewardAwards.id, award.id));
      await work(new LockedPayout(tx, award));
      return true;
    });
  }

  /** Median Oren fill price of `mint` over the reference window, as exact numeric text. */
  async referencePrice(mint: string): Promise<string | null> {
    const [row] = await this.db.execute<{ price: string | null }>(sql`
      select percentile_disc(0.5) within group (order by execution_price_usd)::text price
      from trade_fills where token_mint=${mint} and block_time >= ${REFERENCE_WINDOW}`);
    return row?.price ?? null;
  }

  async findPayout(id: string): Promise<PayoutAward | null> {
    const [award] = await this.db
      .select(payoutColumns)
      .from(rewardAwards)
      .innerJoin(rewardWeeks, eq(rewardWeeks.startsAt, rewardAwards.week))
      .where(eq(rewardAwards.id, id));
    return award ?? null;
  }

  /**
   * Returns an attempt to `claimed` so the worker signs a fresh one. Applies
   * only while the award is still in `from` with exactly `signature`, so a
   * receipt that landed meanwhile (the award moved to paid) wins.
   */
  async retryAttempt(
    id: string,
    signature: string,
    from: 'failed' | 'unconfirmed',
  ): Promise<boolean> {
    const row = await transition(this.db, {
      table: rewardAwards,
      machine: payoutStates,
      idColumn: rewardAwards.id,
      stateColumn: rewardAwards.status,
      stateKey: 'status',
      id,
      to: 'claimed',
      from: [from],
      set: {
        attempts: sql`${rewardAwards.attempts} || jsonb_build_array(${rewardAwards.signature})`,
        signature: null,
        signedTx: null,
        issue: null,
        alertedIssue: null,
        lastChecked: null,
      },
      where: [eq(rewardAwards.signature, signature)],
    });
    return row !== null;
  }

  async weekCampaign(week: Date) {
    const [row] = await this.db
      .select()
      .from(rewardWeeks)
      .where(eq(rewardWeeks.startsAt, week));
    return row ?? null;
  }

  weekPayouts(week: Date) {
    return this.db
      .select({
        id: rewardAwards.id,
        place: rewardAwards.place,
        ticker: rewardAwards.ticker,
        status: rewardAwards.status,
        claimedAt: rewardAwards.claimedAt,
        paidAt: rewardAwards.paidAt,
        signature: rewardAwards.signature,
        networkFeeLamports: rewardAwards.networkFeeLamports,
        rentLamports: rewardAwards.rentLamports,
        issue: rewardAwards.issue,
        userId: rewardAwards.userId,
      })
      .from(rewardAwards)
      .where(eq(rewardAwards.week, week))
      .orderBy(asc(rewardAwards.place));
  }

  async setClearance(input: {
    userId: string;
    mint: string;
    country: string;
    validUntil: Date;
    evidence: string;
  }) {
    await this.db
      .insert(rewardClearances)
      .values(input)
      .onConflictDoUpdate({
        target: [rewardClearances.userId, rewardClearances.mint],
        set: {
          country: input.country,
          validUntil: input.validUntil,
          evidence: input.evidence,
        },
      });
  }

  async setPaused(week: Date, paused: boolean): Promise<boolean> {
    const rows = await this.db
      .update(rewardWeeks)
      .set({ paused })
      .where(eq(rewardWeeks.startsAt, week))
      .returning({ startsAt: rewardWeeks.startsAt });
    return rows.length > 0;
  }

  /** Records an operator decision for a qualifying account of a closed, unsettled week. */
  review(input: {
    week: Date;
    userId: string;
    eligible: boolean;
    reason: string;
    now?: number;
  }): Promise<void> {
    return this.db.transaction(async (tx) => {
      const [campaign] = await tx
        .select({ settledAt: rewardWeeks.settledAt, mints: rewardWeeks.mints })
        .from(rewardWeeks)
        .where(eq(rewardWeeks.startsAt, input.week))
        .for('update');
      if (!campaign || campaign.settledAt)
        throw new RewardsOperatorError('Week is missing or settled');
      if (weekEnd(input.week).getTime() > (input.now ?? Date.now()))
        throw new RewardsOperatorError('Review after the week closes');
      const [candidate] = await this.ranking(
        input.week,
        campaign.mints,
        input.userId,
        tx,
      );
      if (!candidate || !meetsThresholds(candidate))
        throw new RewardsOperatorError('No qualifying trades');
      await tx
        .insert(rewardReviews)
        .values({
          week: input.week,
          userId: input.userId,
          reviewedMint: candidate.mint,
          eligible: input.eligible,
          reason: input.reason,
        })
        .onConflictDoUpdate({
          target: [rewardReviews.week, rewardReviews.userId],
          set: {
            reviewedMint: candidate.mint,
            eligible: input.eligible,
            reason: input.reason,
          },
        });
    });
  }
}

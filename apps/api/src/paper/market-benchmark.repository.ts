import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gte, inArray, lt, lte, sql } from 'drizzle-orm';
import type {
  AiAccountId,
  MarketBook,
  MarketRound,
  ScreenRow,
  SwitchReading,
} from '../../types/paper-market';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import {
  paperAiAccounts as accounts,
  paperMarketAccounts as previousAccounts,
  paperAiScreens as screens,
} from '../database/schema';

export type BenchmarkAccount = typeof accounts.$inferSelect;
export type BenchmarkScan = {
  universe: ScreenRow[];
  market: SwitchReading | null;
};

/** The account a claim holds: unchanged since the claim bumped its revision. */
const fenceOf = (claimed: BenchmarkAccount) =>
  and(
    eq(accounts.accountId, claimed.accountId),
    eq(accounts.revision, claimed.revision),
  );

/**
 * The market benchmark's accounts and hourly scans (`paper_ai_accounts`,
 * `paper_ai_screens`), plus the archived mixed-policy cohort it reports.
 */
@Injectable()
export class MarketBenchmarkRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /** One statement funds the cohort on the same clock. A redeploy cannot top it up. */
  async fund(ids: readonly AiAccountId[], book: () => MarketBook) {
    await this.db
      .insert(accounts)
      .values(ids.map((accountId) => ({ accountId, state: book() })))
      .onConflictDoNothing();
  }

  /** Cohort accounts due for a review before their final hour. */
  due(ids: readonly AiAccountId[], finalHour: number) {
    return this.db
      .select()
      .from(accounts)
      .where(
        and(
          inArray(accounts.accountId, [...ids]),
          lt(accounts.epoch, finalHour),
          lte(accounts.nextAt, new Date()),
        ),
      );
  }

  /** Claims an account for one review; undefined when another poll got there first. */
  async claim(
    account: BenchmarkAccount,
    nextAt: Date,
  ): Promise<BenchmarkAccount | undefined> {
    const [claimed] = await this.db
      .update(accounts)
      .set({ nextAt, revision: sql`${accounts.revision}+1` })
      .where(
        and(
          eq(accounts.accountId, account.accountId),
          eq(accounts.revision, account.revision),
        ),
      )
      .returning();
    return claimed;
  }

  async saveRound(
    claimed: BenchmarkAccount,
    update: {
      epoch: number;
      state: MarketBook;
      rounds: MarketRound[];
      nextAt: Date;
    },
  ) {
    await this.db
      .update(accounts)
      .set({ ...update, lastError: null })
      .where(fenceOf(claimed));
  }

  async deferRound(claimed: BenchmarkAccount, lastError: string, nextAt: Date) {
    await this.db
      .update(accounts)
      .set({ lastError, nextAt })
      .where(fenceOf(claimed));
  }

  async findScan(hour: number): Promise<BenchmarkScan | undefined> {
    const [saved] = await this.db
      .select()
      .from(screens)
      .where(eq(screens.epoch, hour));
    return saved && { universe: saved.universe, market: saved.market };
  }

  /** Saves the hour's scan unless another poll saved one first, and returns the stored scan. */
  async saveScan(hour: number, scan: BenchmarkScan): Promise<BenchmarkScan> {
    await this.db
      .insert(screens)
      .values({ epoch: hour, universe: scan.universe, market: scan.market })
      .onConflictDoNothing();
    const stored = await this.findScan(hour);
    // The insert above or a concurrent one wrote this row.
    if (!stored) throw new Error('scan_not_saved');
    return stored;
  }

  allAccounts() {
    return this.db.select().from(accounts).orderBy(accounts.accountId);
  }

  /** Scan sizes per hour from `fromHour`, for the report's coverage. */
  scanCoverage(fromHour: number) {
    return this.db
      .select({
        epoch: screens.epoch,
        at: screens.capturedAt,
        count: sql<number>`jsonb_array_length(${screens.universe})`,
      })
      .from(screens)
      .where(gte(screens.epoch, fromHour))
      .orderBy(screens.epoch);
  }

  /** The archived mixed-policy cohort (`paper_market_accounts`). */
  archivedMixed() {
    return this.db
      .select({
        policy: previousAccounts.policy,
        startedAt: previousAccounts.startedAt,
        book: previousAccounts.state,
        rounds: previousAccounts.rounds,
      })
      .from(previousAccounts)
      .orderBy(previousAccounts.policy);
  }
}

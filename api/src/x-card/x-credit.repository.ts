import { Inject, Injectable } from '@nestjs/common';
import { and, count, eq, gte, or, sql } from 'drizzle-orm';
import { formatRaw, parseUiAmount, type RawAmount } from '../common/amount';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { xApiReads, xCardAlerts } from '../database/schema';

/** `x_api_reads.usd` is numeric(10, 4): spend is kept in units of $0.0001. */
export const USD_DECIMALS = 4;

/** Who a paid X read is for: the Oren account and the X account it reads. */
export interface XReadOwner {
  privyUserId: string;
  xUserId: string;
}

/** Whether a read may add to `spent` (today's estimated spend, in $0.0001 units). */
export type CapCheck = (spent: RawAmount) => boolean;

/**
 * A read claimed against the daily checks, or why not: the owner's daily limit, the
 * spend cap (with the spend it was checked against), or the read row is gone.
 */
export type XReadClaim =
  | { readId: number }
  | { refused: 'limit' | 'missing' }
  | { refused: 'cap'; spent: RawAmount };

/**
 * One advisory lock for all X read spend: the daily cap is global, so every
 * check-and-claim against it is serialized.
 */
const X_SPEND_LOCK = 'x-card:spend';

/** The database or an open transaction. */
type Executor = Pick<Database, 'select' | 'execute'>;

async function lockSpend(tx: Executor): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${X_SPEND_LOCK}, 0))`,
  );
}

async function readsSince(
  db: Executor,
  owner: XReadOwner,
  since: Date,
): Promise<number> {
  const [row] = await db
    .select({ reads: count() })
    .from(xApiReads)
    .where(
      and(
        or(
          eq(xApiReads.privyUserId, owner.privyUserId),
          eq(xApiReads.xUserId, owner.xUserId),
        ),
        gte(xApiReads.createdAt, since),
      ),
    );
  return row?.reads ?? 0;
}

async function spentSince(
  db: Executor,
  since: Date | undefined,
): Promise<RawAmount> {
  const [row] = await db
    .select({ total: sql<string>`coalesce(sum(${xApiReads.usd}), 0)` })
    .from(xApiReads)
    .where(since ? gte(xApiReads.createdAt, since) : undefined);
  return parseUiAmount(row?.total ?? '0', USD_DECIMALS);
}

/** X API spend estimates and the operator alerts already sent about them. */
@Injectable()
export class XCreditRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /**
   * Starts a paid read for `owner` with its estimated cost already recorded, unless
   * the owner has made `dailyLimit` reads since `since` or `fitsCap` refuses the
   * spend since `since`. The checks and the insert run in one transaction under the
   * X spend lock, so simultaneous reads (for any accounts) can't all pass the cap.
   */
  async startRead(
    owner: XReadOwner,
    check: {
      since: Date;
      dailyLimit: number;
      usd: RawAmount;
      fitsCap: CapCheck;
    },
  ): Promise<XReadClaim> {
    return this.db.transaction(async (tx) => {
      await lockSpend(tx);
      if ((await readsSince(tx, owner, check.since)) >= check.dailyLimit)
        return { refused: 'limit' };
      const spent = await spentSince(tx, check.since);
      if (!check.fitsCap(spent)) return { refused: 'cap', spent };
      const [row] = await tx
        .insert(xApiReads)
        .values({
          ...owner,
          profiles: 0,
          posts: 0,
          usd: formatRaw(check.usd, USD_DECIMALS),
        })
        .returning({ id: xApiReads.id });
      return { readId: row.id };
    });
  }

  /**
   * Adds `usd` more estimated spend to a started read, when `fitsCap` accepts the
   * spend since `since` (checked and added under the X spend lock). Refused as an
   * error when the read is gone.
   */
  async extendRead(
    readId: number,
    check: { since: Date; usd: RawAmount; fitsCap: CapCheck },
  ): Promise<XReadClaim> {
    return this.db.transaction(async (tx) => {
      await lockSpend(tx);
      const spent = await spentSince(tx, check.since);
      if (!check.fitsCap(spent)) return { refused: 'cap', spent };
      const [row] = await tx
        .update(xApiReads)
        .set({
          usd: sql`${xApiReads.usd} + ${formatRaw(check.usd, USD_DECIMALS)}::numeric`,
        })
        // Only a read started in the same window: one from before midnight would
        // leave this spend out of today's cap.
        .where(
          and(eq(xApiReads.id, readId), gte(xApiReads.createdAt, check.since)),
        )
        .returning({ id: xApiReads.id });
      return row ? { readId: row.id } : { refused: 'missing' };
    });
  }

  /**
   * Adds what X returned to a read and corrects its estimated spend by `usdDelta`
   * (signed; one atomic update).
   */
  async recordRead(
    readId: number,
    profiles: number,
    posts: number,
    usdDelta: string,
  ): Promise<void> {
    await this.db
      .update(xApiReads)
      .set({
        profiles: sql`${xApiReads.profiles} + ${profiles}`,
        posts: sql`${xApiReads.posts} + ${posts}`,
        usd: sql`${xApiReads.usd} + ${usdDelta}::numeric`,
      })
      .where(eq(xApiReads.id, readId));
  }

  /** Removes a read attempt X refused without billing; one X answered any part of stays. */
  async cancelRead(readId: number): Promise<void> {
    await this.db
      .delete(xApiReads)
      .where(
        and(
          eq(xApiReads.id, readId),
          eq(xApiReads.profiles, 0),
          eq(xApiReads.posts, 0),
        ),
      );
  }

  /** Read attempts since `since` for the Oren account or the X account. */
  readsSince(owner: XReadOwner, since: Date): Promise<number> {
    return readsSince(this.db, owner, since);
  }

  /** Estimated spend since `since` (every read when unset), in $0.0001 units. */
  spentSince(since: Date | undefined): Promise<RawAmount> {
    return spentSince(this.db, since);
  }

  /** Claims an alert key. False when it was already sent. */
  async claimAlert(key: string): Promise<boolean> {
    const claimed = await this.db
      .insert(xCardAlerts)
      .values({ key })
      .onConflictDoNothing()
      .returning({ key: xCardAlerts.key });
    return claimed.length > 0;
  }

  /** Gives an alert key back, so the alert is sent the next time it is due. */
  async releaseAlert(key: string): Promise<void> {
    await this.db.delete(xCardAlerts).where(eq(xCardAlerts.key, key));
  }
}

import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  eq,
  gt,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
  type AnyColumn,
} from 'drizzle-orm';
import type {
  WrappedKind,
  WrappedPrivateStats,
  WrappedStats,
} from '../../types/wrapped';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import {
  wrappedAddressLookups,
  wrappedCards,
  wrappedFeatured,
  wrappedLookupScans,
} from '../database/schema';
import {
  ADDRESS_LOOKUP_WINDOW_MS,
  claimAddressLookup,
  WRAPPED_LOOKUP_OWNER,
} from './wrapped.address-limit';

class LookupLimited extends Error {
  constructor() {
    super('limited');
    this.name = 'LookupLimited';
  }
}

export type WrappedRow = typeof wrappedCards.$inferSelect;
export type NewWrappedRow = typeof wrappedCards.$inferInsert;

/** A finished build: one view per kind, null when the wallet had no trades of that kind. */
export interface WrappedViews {
  stats: WrappedStats | null;
  private: WrappedPrivateStats | null;
  cryptoStats: WrappedStats | null;
  cryptoPrivate: WrappedPrivateStats | null;
}

export interface WrappedIdentity {
  name: string | null;
  username: string | null;
  avatarUrl: string | null;
}

/** A deleted card keeps only its id, number, owner and dates. */
function scrubbed() {
  return {
    deletedAt: new Date(),
    wallet: '',
    stats: null,
    private: null,
    cryptoStats: null,
    cryptoPrivate: null,
    shareAmounts: false,
    name: null,
    username: null,
    avatarUrl: null,
  };
}

@Injectable()
export class WrappedRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /**
   * The live picks for a year, in section and position order, with their cards. Only
   * ready, undeleted cards whose owner allowed featuring, inside each pick's time window.
   */
  async featured(
    year: number,
    now = new Date(),
    limit = 48,
  ): Promise<
    {
      section: string;
      title: string | null;
      kind: WrappedKind;
      card: WrappedRow;
    }[]
  > {
    const rows = await this.db
      .select({
        section: wrappedFeatured.section,
        title: wrappedFeatured.title,
        kind: wrappedFeatured.kind,
        card: wrappedCards,
      })
      .from(wrappedFeatured)
      .innerJoin(wrappedCards, eq(wrappedCards.id, wrappedFeatured.cardId))
      .where(
        and(
          eq(wrappedFeatured.year, year),
          lte(wrappedFeatured.startsAt, now),
          or(isNull(wrappedFeatured.endsAt), gt(wrappedFeatured.endsAt, now)),
          eq(wrappedCards.status, 'ready'),
          eq(wrappedCards.allowFeaturing, true),
          isNull(wrappedCards.deletedAt),
        ),
      )
      .orderBy(
        asc(wrappedFeatured.section),
        asc(wrappedFeatured.position),
        asc(wrappedFeatured.id),
      )
      .limit(limit);
    return rows;
  }

  async findActive(id: string): Promise<WrappedRow | undefined> {
    const [row] = await this.db
      .select()
      .from(wrappedCards)
      .where(and(eq(wrappedCards.id, id), isNull(wrappedCards.deletedAt)))
      .limit(1);
    return row;
  }

  async findActiveByWallet(
    wallet: string,
    year: number,
    scope: 'any' | 'owner' | 'lookup' = 'any',
  ): Promise<WrappedRow | undefined> {
    const whose =
      scope === 'lookup'
        ? eq(wrappedCards.privyUserId, WRAPPED_LOOKUP_OWNER)
        : scope === 'owner'
          ? ne(wrappedCards.privyUserId, WRAPPED_LOOKUP_OWNER)
          : undefined;
    const [row] = await this.db
      .select()
      .from(wrappedCards)
      .where(
        and(
          eq(wrappedCards.wallet, wallet),
          eq(wrappedCards.year, year),
          isNull(wrappedCards.deletedAt),
          whose,
        ),
      )
      .limit(1);
    return row;
  }

  /**
   * Creates the wallet's card for the year in the building state. Returns undefined when
   * another request made it first; the unique index keeps one active card.
   */
  async insertBuilding(row: NewWrappedRow): Promise<WrappedRow | undefined> {
    const [created] = await this.db
      .insert(wrappedCards)
      // Written from here, not now(), so `restart` can match it to the millisecond.
      .values({
        ...row,
        status: 'building',
        scanned: 0,
        total: null,
        buildId: newBuildId(),
        updatedAt: new Date(),
      })
      .onConflictDoNothing()
      .returning();
    return created;
  }

  /**
   * Restarts a build on an existing card, keeping its id, number and last stats so a
   * shared link keeps working. Succeeds only if the row hasn't changed since it was read
   * (`seen`), so two replicas can't both restart it. A new owner (the wallet moved to
   * another Oren account) never inherits the last owner's choice to share amounts or to
   * be featured on the Wrapped page, nor the last build's views: those were made for someone else, and if this build fails
   * they'd otherwise show under the new owner's name.
   */
  async restart(
    id: string,
    seen: Date,
    privyUserId: string,
    identity: WrappedIdentity,
  ): Promise<WrappedRow | undefined> {
    const sameOwner = sql`${wrappedCards.privyUserId} = ${privyUserId}`;
    const keepIfSameOwner = (column: AnyColumn) =>
      sql`CASE WHEN ${sameOwner} THEN ${column} ELSE NULL END`;
    const [row] = await this.db
      .update(wrappedCards)
      .set({
        privyUserId,
        ...identity,
        shareAmounts: sql<boolean>`CASE WHEN ${sameOwner} THEN ${wrappedCards.shareAmounts} ELSE false END`,
        allowFeaturing: sql<boolean>`CASE WHEN ${sameOwner} THEN ${wrappedCards.allowFeaturing} ELSE false END`,
        stats: keepIfSameOwner(wrappedCards.stats),
        private: keepIfSameOwner(wrappedCards.private),
        cryptoStats: keepIfSameOwner(wrappedCards.cryptoStats),
        cryptoPrivate: keepIfSameOwner(wrappedCards.cryptoPrivate),
        status: 'building',
        scanned: 0,
        total: null,
        buildId: newBuildId(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(wrappedCards.id, id),
          isNull(wrappedCards.deletedAt),
          eq(wrappedCards.updatedAt, seen),
        ),
      )
      .returning();
    return row;
  }

  /**
   * Records scan progress; also shows other replicas the build is alive. Without
   * `scanned`, it only marks the build alive (the work after the scan).
   */
  async progress(
    id: string,
    buildId: string,
    progress?: { scanned: number; total: number },
  ): Promise<void> {
    await this.db
      .update(wrappedCards)
      .set({ ...(progress ?? {}), updatedAt: new Date() })
      .where(this.running(id, buildId));
  }

  /**
   * Ends a build, if it's still the card's running build: a build that stalled and was
   * taken over can't overwrite the one that replaced it. A card deleted meanwhile stays
   * deleted. The owner's kind is kept when the new views still have it (they may have
   * switched during the rebuild); otherwise the card shows the kind that exists.
   */
  async finish(
    id: string,
    buildId: string,
    result:
      | ({ status: 'ready' } & WrappedViews)
      | { status: 'empty' }
      | { status: 'failed' },
  ): Promise<void> {
    let values:
      Partial<typeof wrappedCards.$inferInsert> | Record<string, unknown>;
    if (result.status === 'empty')
      values = {
        status: result.status,
        stats: null,
        private: null,
        cryptoStats: null,
        cryptoPrivate: null,
      };
    else if (result.status === 'failed') values = { status: result.status };
    else {
      const crypto = result.cryptoStats ? 'crypto' : 'stocks';
      const stocks = result.stats ? 'stocks' : 'crypto';
      values = {
        ...result,
        kind: sql`CASE WHEN ${wrappedCards.kind} = 'crypto' THEN ${crypto} ELSE ${stocks} END`,
      };
    }
    await this.db
      .update(wrappedCards)
      .set({ ...values, updatedAt: new Date() })
      .where(this.running(id, buildId));
  }

  /**
   * Changes the owner's choices on a finished card: which kind it shows and whether it
   * shares amounts. A kind can only be chosen when the card has a view for it; a card
   * being rebuilt keeps its last views. Returns the updated row, or undefined when the
   * card isn't theirs or lacks that view.
   */
  async updateChoices(
    id: string,
    privyUserId: string,
    changes: { kind?: WrappedKind; shareAmounts?: boolean },
  ): Promise<WrappedRow | undefined> {
    const view =
      changes.kind === 'crypto'
        ? isNotNull(wrappedCards.cryptoStats)
        : changes.kind === 'stocks'
          ? isNotNull(wrappedCards.stats)
          : undefined;
    const [row] = await this.db
      .update(wrappedCards)
      .set(changes)
      .where(and(this.owned(id, privyUserId), view))
      .returning();
    return row;
  }

  /**
   * How a card's numbers compare with every finished card of the same year that has a
   * view of this kind: how many made more trades (and the total), and, among cards with
   * the same number-one asset, how many traded it more (and how many share it). Reads
   * counts only; no wallet ever leaves the database.
   */
  async rankCounts(input: {
    kind: WrappedKind;
    year: number;
    trades: number;
    topAssetId?: string;
    topAssetTrades?: number;
  }): Promise<{
    above: number;
    total: number;
    topAbove: number;
    topFans: number;
  }> {
    const column =
      input.kind === 'crypto' ? wrappedCards.cryptoStats : wrappedCards.stats;
    const trades = sql<number>`(${column}->>'trades')::int`;
    const topId = sql<string>`${column}->'topStocks'->0->>'assetId'`;
    const topTrades = sql<number>`(${column}->'topStocks'->0->>'trades')::int`;
    const sameTop = input.topAssetId
      ? sql`${topId} = ${input.topAssetId}`
      : sql`false`;
    const [row] = await this.db
      .select({
        above: sql<number>`count(*) filter (where ${trades} > ${input.trades})::int`,
        total: sql<number>`count(*)::int`,
        topAbove: sql<number>`count(*) filter (where ${sameTop} and ${topTrades} > ${input.topAssetTrades ?? 0})::int`,
        topFans: sql<number>`count(*) filter (where ${sameTop})::int`,
      })
      .from(wrappedCards)
      .where(
        and(
          eq(wrappedCards.status, 'ready'),
          eq(wrappedCards.year, input.year),
          isNull(wrappedCards.deletedAt),
          isNotNull(column),
          // Pasted-address cards are not Oren traders and must not move anyone's rank.
          ne(wrappedCards.privyUserId, WRAPPED_LOOKUP_OWNER),
        ),
      );
    return {
      above: Number(row?.above ?? 0),
      total: Number(row?.total ?? 0),
      topAbove: Number(row?.topAbove ?? 0),
      topFans: Number(row?.topFans ?? 0),
    };
  }

  /**
   * Records one pasted address, and a scan when one is starting. The budget lock is
   * taken before the address lock. A refusal or a full hour rolls the transaction
   * back, so neither path leaves a row behind. Expired rows for this hash are
   * removed only when the claim is allowed.
   */
  async beginAddressLookup(input: {
    ipHash: string;
    wallet: string;
    scan: boolean;
    budget: number;
    now?: number;
  }): Promise<'ok' | 'limited' | 'busy'> {
    try {
      return await this.db.transaction(async (tx) => {
        // A caller-supplied clock is for tests. Otherwise read the database
        // clock after the lock, so a claim cannot ignore a row committed while
        // this one was waiting.
        let now = input.now;
        if (input.scan) {
          now = await clockAfterLock(
            tx,
            sql`hashtext('wrapped-lookup-budget')`,
            now,
          );
          const [countRow] = await tx
            .select({
              n: sql<number>`count(*)::int`,
            })
            .from(wrappedLookupScans)
            .where(
              gt(wrappedLookupScans.startedAt, new Date(now - 60 * 60_000)),
            );
          if (Number(countRow?.n ?? 0) >= input.budget) return 'busy';
        }
        now = await clockAfterLock(
          tx,
          sql`hashtext(${input.ipHash})`,
          input.now,
        );
        const cutoff = new Date(now - ADDRESS_LOOKUP_WINDOW_MS);
        await tx
          .delete(wrappedAddressLookups)
          .where(
            and(
              eq(wrappedAddressLookups.ipHash, input.ipHash),
              lt(wrappedAddressLookups.seenAt, cutoff),
            ),
          );
        const rows = await tx
          .select({
            wallet: wrappedAddressLookups.wallet,
            seenAt: wrappedAddressLookups.seenAt,
          })
          .from(wrappedAddressLookups)
          .where(eq(wrappedAddressLookups.ipHash, input.ipHash));
        const decision = claimAddressLookup(
          rows.map((row) => ({
            wallet: row.wallet,
            seenAt: row.seenAt.getTime(),
          })),
          input.wallet,
          now,
        );
        if (!decision.allowed) throw new LookupLimited();
        const seenAt = new Date(now);
        await tx
          .insert(wrappedAddressLookups)
          .values({ ipHash: input.ipHash, wallet: input.wallet, seenAt })
          .onConflictDoUpdate({
            target: [
              wrappedAddressLookups.ipHash,
              wrappedAddressLookups.wallet,
            ],
            set: { seenAt },
          });
        if (input.scan)
          await tx.insert(wrappedLookupScans).values({ startedAt: seenAt });
        return 'ok';
      });
    } catch (error) {
      if (error instanceof LookupLimited) return 'limited';
      throw error;
    }
  }

  /** Drops expired address rows and old scan markers. Not part of a claim. */
  async pruneAddressLookups(now = Date.now()): Promise<void> {
    const cutoff = new Date(now - ADDRESS_LOOKUP_WINDOW_MS);
    await this.db
      .delete(wrappedAddressLookups)
      .where(lt(wrappedAddressLookups.seenAt, cutoff));
    await this.db
      .delete(wrappedLookupScans)
      .where(lt(wrappedLookupScans.startedAt, new Date(now - 2 * 60 * 60_000)));
  }

  /** Soft-deletes the card if it belongs to this Oren account. */
  async deleteOwned(id: string, privyUserId: string): Promise<boolean> {
    const rows = await this.db
      .update(wrappedCards)
      .set({ ...scrubbed(), updatedAt: new Date() })
      .where(this.owned(id, privyUserId))
      .returning({ id: wrappedCards.id });
    return rows.length > 0;
  }

  private running(id: string, buildId: string) {
    return and(
      eq(wrappedCards.id, id),
      eq(wrappedCards.status, 'building'),
      eq(wrappedCards.buildId, buildId),
      isNull(wrappedCards.deletedAt),
    );
  }

  private owned(id: string, privyUserId: string) {
    return and(
      eq(wrappedCards.id, id),
      eq(wrappedCards.privyUserId, privyUserId),
      isNull(wrappedCards.deletedAt),
    );
  }
}

/** A fresh token for one build. */
function newBuildId(): string {
  return randomBytes(9).toString('base64url');
}

/** Takes the advisory lock, then reads the database clock unless a test supplied one. */
async function clockAfterLock(
  tx: { execute: Database['execute'] },
  lockKey: ReturnType<typeof sql>,
  override: number | undefined,
): Promise<number> {
  await tx.execute(sql`select pg_advisory_xact_lock(${lockKey})`);
  if (override !== undefined) return override;
  const rows = await tx.execute<{ now: Date | string }>(
    sql`select clock_timestamp() as now`,
  );
  const value = rows[0]?.now;
  const time =
    value instanceof Date ? value.getTime() : Date.parse(String(value));
  if (!Number.isFinite(time)) throw new Error('database clock unavailable');
  return time;
}

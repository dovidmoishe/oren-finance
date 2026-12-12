import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, inArray, lt, sql } from 'drizzle-orm';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { clientLimitHits } from '../database/schema';
import {
  decideClientLimit,
  type ClientLimitBucket,
  type ClientLimitDecision,
} from './client-limit.buckets';

/** The database returned no usable clock inside the limiter transaction. */
export class ClientLimitClockError extends Error {
  override name = 'ClientLimitClockError';
  constructor() {
    super('database clock unavailable');
  }
}

export type ClientLimitClaim =
  { ok: true; ids: number[] } | Extract<ClientLimitDecision, { ok: false }>;

/** The only code that reads or writes `client_limit_hits`. */
@Injectable()
export class ClientLimitRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /**
   * Counts every bucket's hits in the window and, when all have room, records
   * one hit per bucket. Check and insert share one transaction under a
   * per-action advisory lock, so concurrent takes cannot both see the last
   * free slot. `now` is for tests; otherwise the database clock read after the
   * lock is used, so a take never ignores a row committed while it waited.
   */
  async take(input: {
    action: string;
    buckets: ClientLimitBucket[];
    windowMs: number;
    now?: number;
  }): Promise<ClientLimitClaim> {
    return this.db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended('client-limit:' || ${input.action}, 0))`,
      );
      const now = input.now ?? (await databaseNow(tx));
      const keys = input.buckets.map((bucket) => bucket.key);
      const rows = await tx
        .select({
          key: clientLimitHits.key,
          createdAt: clientLimitHits.createdAt,
        })
        .from(clientLimitHits)
        .where(
          and(
            eq(clientLimitHits.action, input.action),
            inArray(clientLimitHits.key, keys),
            gt(clientLimitHits.createdAt, new Date(now - input.windowMs)),
          ),
        );
      const decision = decideClientLimit(
        input.buckets,
        rows.map((row) => ({ key: row.key, at: row.createdAt.getTime() })),
        input.windowMs,
        now,
      );
      if (!decision.ok) return decision;
      const createdAt = new Date(now);
      const inserted = await tx
        .insert(clientLimitHits)
        .values(keys.map((key) => ({ action: input.action, key, createdAt })))
        .returning({ id: clientLimitHits.id });
      return { ok: true as const, ids: inserted.map((row) => row.id) };
    });
  }

  /** Deletes exactly these hits of this action. Returns how many were removed. */
  async release(action: string, ids: number[]): Promise<number> {
    if (!ids.length) return 0;
    const removed = await this.db
      .delete(clientLimitHits)
      .where(
        and(
          eq(clientLimitHits.action, action),
          inArray(clientLimitHits.id, ids),
        ),
      )
      .returning({ id: clientLimitHits.id });
    return removed.length;
  }

  /** Deletes hits older than `before`, for every action. Returns the count. */
  async prune(before: Date): Promise<number> {
    const removed = await this.db
      .delete(clientLimitHits)
      .where(lt(clientLimitHits.createdAt, before))
      .returning({ id: clientLimitHits.id });
    return removed.length;
  }
}

async function databaseNow(tx: {
  execute: Database['execute'];
}): Promise<number> {
  const rows = await tx.execute<{ now: Date | string }>(
    sql`select clock_timestamp() as now`,
  );
  const value = rows[0]?.now;
  const time =
    value instanceof Date ? value.getTime() : Date.parse(String(value));
  if (!Number.isFinite(time)) throw new ClientLimitClockError();
  return time;
}

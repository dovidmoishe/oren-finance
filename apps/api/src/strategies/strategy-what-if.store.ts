import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { AssetRef } from '../../types/strategies';
import type { WhatIfStatus } from '../../types/strategy-what-if';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { strategyRuns, strategyWhatIfs } from '../database/schema';
import { WHAT_IF_EXPIRE_DAYS, type WhatIfResult } from './what-if';

export type WhatIfRow = typeof strategyWhatIfs.$inferSelect;

/** Statuses a row may move to from each status; anything else is refused. */
export const WHAT_IF_TRANSITIONS: Record<WhatIfStatus, WhatIfStatus[]> = {
  open: ['open', 'done', 'expired'],
  done: [],
  expired: [],
};

/** How long a claimed row waits before the job reads its closes again. */
const RECHECK = '6 hours';

/** What each paper trade and skipped order would have done the other way (`strategy_what_ifs`). */
@Injectable()
export class StrategyWhatIfStore {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /**
   * Adds a row for every recent fill and skipped order that lacks one. Only
   * events whose payload names a side, an asset and a whole USDC amount
   * qualify; older ones could never be measured before they expired.
   */
  async seed(now: Date, limit = 500): Promise<number> {
    const rows = await this.db.execute<{ event_id: number }>(sql`
      INSERT INTO strategy_what_ifs (event_id, run_id, kind, side, asset, usdc_raw, event_at)
      SELECT e.id, e.run_id, e.type, e.payload->>'side', e.payload->>'asset',
        (e.payload->>'usdcRaw')::bigint, e.at
      FROM strategy_events e
      WHERE e.type IN ('fill', 'skip')
        AND e.at > ${now.toISOString()}::timestamptz - ${`${WHAT_IF_EXPIRE_DAYS} days`}::interval
        AND e.payload->>'side' IN ('buy', 'sell')
        AND e.payload->>'asset' IS NOT NULL
        AND e.payload->>'usdcRaw' ~ '^[0-9]{1,18}$'
        AND NOT EXISTS (SELECT 1 FROM strategy_what_ifs w WHERE w.event_id = e.id)
      ORDER BY e.id
      LIMIT ${limit}
      ON CONFLICT (event_id) DO NOTHING
      RETURNING event_id`);
    return rows.length;
  }

  /**
   * Claims open rows not read in the last few hours, oldest check first.
   * Claiming stamps `checked_at` in the same statement, so two workers never
   * read the same row at once.
   */
  async claimOpen(now: Date, limit = 100): Promise<WhatIfRow[]> {
    const ids = await this.db.execute<{ event_id: number }>(sql`
      UPDATE strategy_what_ifs SET checked_at = ${now.toISOString()}::timestamptz
      WHERE event_id IN (
        SELECT event_id FROM strategy_what_ifs
        WHERE status = 'open'
          AND (checked_at IS NULL OR checked_at < ${now.toISOString()}::timestamptz - ${RECHECK}::interval)
        ORDER BY checked_at NULLS FIRST, event_id
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING event_id`);
    if (!ids.length) return [];
    return this.db
      .select()
      .from(strategyWhatIfs)
      .where(
        inArray(
          strategyWhatIfs.eventId,
          ids.map((r) => Number(r.event_id)),
        ),
      );
  }

  /** Each run's resolved assets, to read the same closes the run decided on. */
  async refs(runIds: string[]): Promise<Map<string, Record<string, AssetRef>>> {
    if (!runIds.length) return new Map();
    const rows = await this.db
      .select({ id: strategyRuns.id, refs: strategyRuns.refs })
      .from(strategyRuns)
      .where(inArray(strategyRuns.id, runIds));
    return new Map(rows.map((r) => [r.id, r.refs ?? {}]));
  }

  /**
   * Stores a measurement, only while the row is still `open`. Returns false
   * when the row had already settled, so a late worker changes nothing.
   */
  async save(eventId: number, result: WhatIfResult): Promise<boolean> {
    const from = (Object.keys(WHAT_IF_TRANSITIONS) as WhatIfStatus[]).filter(
      (s) => WHAT_IF_TRANSITIONS[s].includes(result.status),
    );
    const rows = await this.db
      .update(strategyWhatIfs)
      .set({
        status: result.status,
        baseSession: result.baseSession,
        baseClose: result.baseClose,
        outcomes: result.outcomes,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(strategyWhatIfs.eventId, eventId),
          inArray(strategyWhatIfs.status, from),
        ),
      )
      .returning({ eventId: strategyWhatIfs.eventId });
    return rows.length > 0;
  }

  /** The owner's run's rows, newest event first; none for someone else's run. */
  async forRun(
    runId: string,
    ownerId: string,
    limit = 200,
  ): Promise<WhatIfRow[]> {
    const rows = await this.db
      .select({ row: strategyWhatIfs })
      .from(strategyWhatIfs)
      .innerJoin(strategyRuns, eq(strategyRuns.id, strategyWhatIfs.runId))
      .where(
        and(
          eq(strategyWhatIfs.runId, runId),
          eq(strategyRuns.ownerId, ownerId),
        ),
      )
      .orderBy(desc(strategyWhatIfs.eventAt), desc(strategyWhatIfs.eventId))
      .limit(limit);
    return rows.map((r) => r.row);
  }
}

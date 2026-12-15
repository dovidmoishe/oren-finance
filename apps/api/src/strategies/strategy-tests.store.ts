import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  and,
  count,
  desc,
  eq,
  gte,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from 'drizzle-orm';
import type {
  Params,
  StrategyTestResult,
  StrategyTestStatus,
  StrategyTestView,
  TestAssetSource,
} from '../../types/strategies';
import { defineStateMachine, transition } from '../common/state/transition';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { strategyTests } from '../database/schema';

/** running -> done | failed; the CHECK constraint in migration 0045 holds the same values. */
/** The owner already has a test running. */
export class TestInProgressError extends Error {
  constructor() {
    super('A test is already running. Wait for it to finish.');
  }
}

/** The owner started the most tests a day allows. */
export class TestDailyLimitError extends Error {
  constructor(readonly perDay: number) {
    super(`You can start ${perDay} tests a day. Try again tomorrow.`);
  }
}

export const testStates = defineStateMachine<StrategyTestStatus>(
  'strategy_test',
  { running: ['done', 'failed'], done: [], failed: [] },
);

export type TestRow = typeof strategyTests.$inferSelect;

/** Strategy tests in Postgres (app memory only; a test moves no money). */
@Injectable()
export class StrategyTestStore {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /**
   * Claims a test slot and inserts the row in one transaction, locked per
   * owner, so concurrent starts cannot pass the daily cap or run two at once.
   */
  async create(
    input: {
      ownerId: string;
      versionId: string;
      assets: string[];
      params: Params;
      startingUsd: number;
      windowStart: string;
      windowEnd: string;
      /** Where each asset's closes come from, pinned for the replay and any recovery. */
      sources: TestAssetSource[];
    },
    limit: { since: Date; perDay: number },
  ): Promise<TestRow> {
    return this.db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${'strategy_tests:' + input.ownerId}))`,
      );
      const [{ running }] = await tx
        .select({ running: count() })
        .from(strategyTests)
        .where(
          and(
            eq(strategyTests.ownerId, input.ownerId),
            eq(strategyTests.status, 'running'),
          ),
        );
      if (running > 0) throw new TestInProgressError();
      const [{ n }] = await tx
        .select({ n: count() })
        .from(strategyTests)
        .where(
          and(
            eq(strategyTests.ownerId, input.ownerId),
            gte(strategyTests.createdAt, limit.since),
          ),
        );
      if (n >= limit.perDay) throw new TestDailyLimitError(limit.perDay);
      const [row] = await tx.insert(strategyTests).values(input).returning();
      return row;
    });
  }

  /** Tests the owner started since `since`, for the daily limit. */
  async countSince(ownerId: string, since: Date): Promise<number> {
    const [{ n }] = await this.db
      .select({ n: count() })
      .from(strategyTests)
      .where(
        and(
          eq(strategyTests.ownerId, ownerId),
          gte(strategyTests.createdAt, since),
        ),
      );
    return n;
  }

  async finish(
    id: string,
    out: {
      result: StrategyTestResult;
      sources: TestAssetSource[];
      summary: string;
      summaryModel: string;
      recovery?: boolean;
    },
  ) {
    return transition(this.db, {
      table: strategyTests,
      machine: testStates,
      idColumn: strategyTests.id,
      stateColumn: strategyTests.status,
      stateKey: 'status',
      id,
      to: 'done',
      where: [
        out.recovery
          ? isNotNull(strategyTests.recoveredAt)
          : isNull(strategyTests.recoveredAt),
      ],
      set: {
        result: out.result,
        sources: out.sources,
        summary: out.summary,
        summaryModel: out.summaryModel,
        finishedAt: new Date(),
        updatedAt: new Date(),
      },
    });
  }

  async fail(id: string, error: string, recovery = false) {
    return transition(this.db, {
      table: strategyTests,
      machine: testStates,
      idColumn: strategyTests.id,
      stateColumn: strategyTests.status,
      stateKey: 'status',
      id,
      to: 'failed',
      where: [
        recovery
          ? isNotNull(strategyTests.recoveredAt)
          : isNull(strategyTests.recoveredAt),
      ],
      set: {
        error: error.slice(0, 500),
        finishedAt: new Date(),
        updatedAt: new Date(),
      },
    });
  }

  /** The conditional update fences late writes by the original process. */
  async claimRecovery(before: Date) {
    const t = strategyTests;
    return this.db.transaction(async (tx) => {
      const [candidate] = await tx
        .select({ id: t.id })
        .from(t)
        .where(
          and(
            eq(t.status, 'running'),
            lt(t.createdAt, before),
            isNull(t.recoveredAt),
            isNotNull(t.windowStart),
            isNotNull(t.windowEnd),
          ),
        )
        .orderBy(t.createdAt)
        .limit(1)
        .for('update', { skipLocked: true });
      if (!candidate) return null;
      const [row] = await tx
        .update(t)
        .set({ recoveredAt: sql`now()`, updatedAt: sql`now()` })
        .where(eq(t.id, candidate.id))
        .returning();
      return row;
    });
  }

  /** Only a second timeout or a legacy row without dates is terminal. */
  async failStale(before: Date) {
    const t = strategyTests;
    const stale = await this.db
      .select({ id: t.id, recoveredAt: t.recoveredAt })
      .from(t)
      .where(
        and(
          eq(t.status, 'running'),
          lt(t.createdAt, before),
          or(
            lt(t.recoveredAt, before),
            isNull(t.windowStart),
            isNull(t.windowEnd),
          ),
        ),
      );
    let n = 0;
    for (const row of stale)
      if (
        await this.fail(
          row.id,
          'The test stopped before it finished',
          !!row.recoveredAt,
        )
      )
        n++;
    return n;
  }

  async get(id: string, ownerId: string): Promise<TestRow> {
    const [row] = await this.db
      .select()
      .from(strategyTests)
      .where(and(eq(strategyTests.id, id), eq(strategyTests.ownerId, ownerId)));
    if (!row) throw new NotFoundException('test not found');
    return row;
  }

  async list(
    ownerId: string,
    versionId?: string,
    limit = 20,
  ): Promise<TestRow[]> {
    return this.db
      .select()
      .from(strategyTests)
      .where(
        and(
          eq(strategyTests.ownerId, ownerId),
          versionId ? eq(strategyTests.versionId, versionId) : undefined,
        ),
      )
      .orderBy(desc(strategyTests.createdAt))
      .limit(limit);
  }
}

/** A row as the API returns it. Lists leave out the full result. */
export function testView(row: TestRow, full = true): StrategyTestView {
  return {
    id: row.id,
    versionId: row.versionId,
    status: row.status,
    assets: row.assets,
    params: row.params,
    startingUsd: row.startingUsd,
    windowStart: row.windowStart,
    windowEnd: row.windowEnd,
    sources: row.sources,
    result: full ? row.result : null,
    endUsd: row.result?.endUsd ?? null,
    buyAndHoldEndUsd: row.result?.buyAndHoldEndUsd ?? null,
    summary: row.summary,
    summaryModel: row.summaryModel,
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}

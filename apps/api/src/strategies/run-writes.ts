import { NotFoundException } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { Database } from '../database/database.provider';
import {
  strategyEvents,
  strategyRuns,
  type StrategyEventType,
} from '../database/schema';

export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
export type RunRow = typeof strategyRuns.$inferSelect;
export type { StrategyEventType };

/** Lock the run, check ownership, apply a change. */
export function lockRun(
  db: Database,
  runId: string,
  ownerId: string | undefined,
  fn: (tx: Tx, run: RunRow) => Promise<RunRow>,
) {
  return db.transaction(async (tx) => {
    const [run] = await tx
      .select()
      .from(strategyRuns)
      .where(eq(strategyRuns.id, runId))
      .for('update');
    if (!run || (ownerId !== undefined && run.ownerId !== ownerId))
      throw new NotFoundException('run not found');
    return fn(tx, run);
  });
}

export async function insertEvent(
  tx: Tx,
  runId: string,
  type: StrategyEventType,
  payload: Record<string, unknown>,
  explanation: string,
) {
  await tx.insert(strategyEvents).values({ runId, type, payload, explanation });
}

/** Every write to a run bumps its revision. */
export const bump = (run: RunRow) => ({
  revision: run.revision + 1,
  updatedAt: sql`now()`,
});

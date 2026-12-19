import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import {
  strategies,
  strategyEvents,
  strategyRuns,
  strategyVersions,
} from '../database/strategies.schema';
import type { Decision } from '../../types/strategies';
import {
  buildAgentDebrief,
  type DebriefEventRow,
  type DebriefRunRow,
} from './debrief';

/** Event types the debrief reads as actions. */
const DEBRIEF_EVENT_TYPES = [
  'fill',
  'skip',
  'hold',
  'release',
  'ended',
] as const;

/** Events read per run at most; an agent that decides hourly stays well under it. */
const EVENTS_PER_RUN = 200;

/**
 * Read-only access to an owner's runs for the debrief. Lives beside the
 * strategy tables so the notification worker needs no other strategies code.
 */
@Injectable()
export class StrategyDebriefRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async forOwner(ownerId: string, since: Date, until: Date) {
    const runRows = await this.db
      .select({
        id: strategyRuns.id,
        runName: strategyRuns.name,
        strategyName: strategies.name,
        mode: strategyRuns.mode,
        holds: strategyRuns.holds,
        endedAt: strategyRuns.endedAt,
        createdAt: strategyRuns.createdAt,
        openFindings: sql<number>`(select count(*)::int from strategy_findings f where f.run_id = ${strategyRuns.id} and f.status = 'open')`,
        // Every evaluation is stored here, even when nothing changed.
        latestDecision: sql<Pick<
          Decision,
          'targets' | 'checks'
        > | null>`(select json_build_object('targets', d.targets, 'checks', d.checks) from strategy_decisions d where d.run_id = ${strategyRuns.id} and d.at >= ${since.toISOString()}::timestamptz and d.at < ${until.toISOString()}::timestamptz order by d.at desc limit 1)`,
      })
      .from(strategyRuns)
      .innerJoin(
        strategyVersions,
        eq(strategyVersions.id, strategyRuns.versionId),
      )
      .innerJoin(strategies, eq(strategies.id, strategyVersions.strategyId))
      .where(
        and(
          eq(strategyRuns.ownerId, ownerId),
          lt(strategyRuns.createdAt, until),
          or(isNull(strategyRuns.endedAt), gte(strategyRuns.endedAt, since)),
        ),
      );

    const runs: DebriefRunRow[] = runRows.map((row) => ({
      id: row.id,
      name: row.runName ?? row.strategyName,
      mode: row.mode,
      holds: row.holds,
      endedAt: row.endedAt,
      createdAt: row.createdAt,
      openFindings: row.openFindings,
      latestDecision: row.latestDecision,
    }));

    // One read per run, so a busy agent can't crowd a quiet one out of its
    // window. An owner has at most a handful of runs live in a day.
    const events: DebriefEventRow[] = (
      await Promise.all(
        runs.map((run) =>
          this.db
            .select({
              id: strategyEvents.id,
              runId: strategyEvents.runId,
              at: strategyEvents.at,
              type: strategyEvents.type,
              explanation: strategyEvents.explanation,
            })
            .from(strategyEvents)
            .where(
              and(
                eq(strategyEvents.runId, run.id),
                inArray(strategyEvents.type, [...DEBRIEF_EVENT_TYPES]),
                gte(strategyEvents.at, since),
                lt(strategyEvents.at, until),
              ),
            )
            .orderBy(desc(strategyEvents.id))
            .limit(EVENTS_PER_RUN),
        ),
      )
    ).flat();

    return buildAgentDebrief(runs, events, since, until);
  }
}

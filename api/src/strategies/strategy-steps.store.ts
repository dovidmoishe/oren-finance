import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, isNull, lte } from 'drizzle-orm';
import type { PaperRunBook } from '../../types/strategies';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { strategyDecisions, strategyRuns } from '../database/schema';
import {
  type Decision,
  type StrategyContext,
  type StrategyState,
} from './contract';
import { explainChange } from './explain';
import { liftHold, runStatus } from './holds';
import {
  bump,
  insertEvent,
  lockRun,
  type RunRow,
  type StrategyEventType,
} from './run-writes';
import { sha256 } from './strategy-versions.store';

/**
 * The worker's writes to paper runs: claiming due runs, saving each step's
 * book and events, and recording the decisions explanations are built from.
 */
@Injectable()
export class StrategyStepStore {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /**
   * Claims paper runs that are due, for one worker at a time: each claimed
   * run's next step moves `leaseMs` ahead, so another tick skips it while
   * this one works.
   */
  async claimDue(limit = 8, leaseMs = 10 * 60_000): Promise<RunRow[]> {
    return this.db.transaction(async (tx) => {
      const due = await tx
        .select()
        .from(strategyRuns)
        .where(
          and(
            eq(strategyRuns.mode, 'paper'),
            isNull(strategyRuns.endedAt),
            lte(strategyRuns.nextAt, new Date()),
          ),
        )
        .orderBy(asc(strategyRuns.nextAt))
        .limit(limit)
        .for('update', { skipLocked: true });
      if (!due.length) return [];
      const lease = new Date(Date.now() + leaseMs);
      return Promise.all(
        due.map(async (run) => {
          const [out] = await tx
            .update(strategyRuns)
            .set({ nextAt: lease })
            .where(eq(strategyRuns.id, run.id))
            .returning();
          return out;
        }),
      );
    });
  }

  /** Saves a paper step: the book, when to step next, and what happened. */
  async saveStep(
    runId: string,
    step: {
      book: PaperRunBook;
      nextAt: Date;
      events: {
        type: StrategyEventType;
        payload: Record<string, unknown>;
        explanation: string;
      }[];
    },
  ) {
    return lockRun(this.db, runId, undefined, async (tx, run) => {
      for (const e of step.events)
        await insertEvent(tx, run.id, e.type, e.payload, e.explanation);
      const [out] = await tx
        .update(strategyRuns)
        .set({ book: step.book, nextAt: step.nextAt, ...bump(run) })
        .where(eq(strategyRuns.id, run.id))
        .returning();
      return out;
    });
  }

  /** Appends events outside a step, such as the summary of the day before. */
  async addEvents(
    runId: string,
    events: {
      type: StrategyEventType;
      payload: Record<string, unknown>;
      explanation: string;
    }[],
  ) {
    if (!events.length) return;
    await this.db.transaction(async (tx) => {
      for (const e of events)
        await insertEvent(tx, runId, e.type, e.payload, e.explanation);
    });
  }

  /** Clears a hold the system placed itself (fresh prices, an open market). */
  async liftSystemHold(runId: string, kind: 'feed' | 'market') {
    return lockRun(this.db, runId, undefined, async (tx, run) => {
      if (!run.holds.some((h) => h.kind === kind)) return run;
      const { holds } = liftHold(run.holds, kind, 'system');
      const [out] = await tx
        .update(strategyRuns)
        .set({ holds, ...bump(run) })
        .where(eq(strategyRuns.id, run.id))
        .returning();
      await insertEvent(
        tx,
        run.id,
        'release',
        { hold: kind },
        kind === 'feed'
          ? 'Prices are fresh again; the run steps again.'
          : 'The market is open again; the run steps again.',
      );
      return out;
    });
  }

  /** The latest recorded decision, for explaining fills. */
  async lastDecision(runId: string) {
    const [d] = await this.db
      .select()
      .from(strategyDecisions)
      .where(eq(strategyDecisions.runId, runId))
      .orderBy(desc(strategyDecisions.at))
      .limit(1);
    return d ?? null;
  }

  /**
   * Record one decision and carry its state. Refused while the run is held or
   * if the state handed in is not the run's current state.
   */
  async recordDecision(
    runId: string,
    input: {
      at: Date;
      ctx: StrategyContext;
      stateIn: StrategyState;
      decision: Decision;
      paramsRevision: number;
    },
  ) {
    return lockRun(this.db, runId, undefined, async (tx, run) => {
      const status = runStatus(run.holds, run.endedAt);
      if (status !== 'running')
        throw new ConflictException(`the run is ${status}`);
      if (input.paramsRevision !== run.paramsRevision)
        throw new ConflictException('params changed since this decision');
      if (JSON.stringify(input.stateIn) !== JSON.stringify(run.state ?? null))
        throw new ConflictException('decided from stale state');
      if (run.lastDecisionAt && input.at <= run.lastDecisionAt)
        throw new ConflictException('a later decision is already recorded');
      const d = input.decision;
      const [previous] = await tx
        .select({
          targets: strategyDecisions.targets,
          checks: strategyDecisions.checks,
        })
        .from(strategyDecisions)
        .where(eq(strategyDecisions.runId, run.id))
        .orderBy(desc(strategyDecisions.at))
        .limit(1);
      await tx.insert(strategyDecisions).values({
        runId: run.id,
        at: input.at,
        versionId: run.versionId,
        paramsRevision: run.paramsRevision,
        contextDigest: sha256(JSON.stringify(input.ctx)),
        targets: d.targets,
        checks: d.checks,
        stateIn: input.stateIn,
        stateOut: d.state,
      });
      const [out] = await tx
        .update(strategyRuns)
        .set({ state: d.state, lastDecisionAt: input.at, ...bump(run) })
        .where(eq(strategyRuns.id, run.id))
        .returning();
      // Every decision is in strategy_decisions; the event log keeps the ones that changed something.
      const change = explainChange(previous ?? null, d);
      if (change)
        await insertEvent(
          tx,
          run.id,
          'decision',
          { at: input.at.toISOString(), targets: d.targets },
          change,
        );
      return out;
    });
  }
}

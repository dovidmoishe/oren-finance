import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { desc, eq, sql } from 'drizzle-orm';
import type {
  DecisionInputs,
  HoldKind,
  PaperRunBook,
} from '../../types/strategies';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { strategyDecisions, strategyRuns } from '../database/schema';
import {
  type Decision,
  type StrategyContext,
  type StrategyState,
} from './contract';
import { explainChange } from './explain';
import { addHold, liftHold, runStatus } from './holds';
import type { StepJob } from './run-jobs';
import { fenceJob } from './run-jobs.store';
import {
  bump,
  insertEvent,
  lockRun,
  type StrategyEventType,
} from './run-writes';
import { sha256 } from './strategy-versions.store';

/** The holds the system places and lifts by itself. */
type SystemHold = 'feed' | 'market';

const RELEASED: Record<SystemHold, string> = {
  feed: 'Prices are fresh again; the run steps again.',
  market: 'The market is open again; the run steps again.',
};

/**
 * The worker's writes to paper runs: saving each step's book and events, and
 * recording the decisions explanations are built from. A step running under a
 * job (`run-jobs.store.ts`) passes it to each write, which checks the job's
 * lease in the same transaction.
 */
@Injectable()
export class StrategyStepStore {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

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
      /** A hold placed in the same commit, such as a stop at a limit. */
      hold?: { kind: HoldKind; cause: string; explanation: string };
      /**
       * A system hold this step shows is over, lifted in the same commit.
       * Lifting only once the step got through means an outage that lasts
       * several steps leaves one hold, not a release and a hold every step.
       */
      lift?: SystemHold;
    },
    /** The job this step runs under; absent only when a test steps a run directly. */
    job?: StepJob,
  ) {
    return lockRun(this.db, runId, undefined, async (tx, run) => {
      if (job) await fenceJob(tx, job, run);
      let holds = run.holds;
      if (step.lift && holds.some((h) => h.kind === step.lift)) {
        holds = liftHold(holds, step.lift, 'system').holds;
        await insertEvent(
          tx,
          run.id,
          'release',
          { hold: step.lift },
          RELEASED[step.lift],
        );
      }
      for (const e of step.events)
        await insertEvent(tx, run.id, e.type, e.payload, e.explanation);
      if (step.hold) {
        const next = addHold(
          holds,
          step.hold.kind,
          step.hold.cause,
          new Date(),
        );
        if (next.changed) {
          holds = next.holds;
          await insertEvent(
            tx,
            run.id,
            'hold',
            { hold: step.hold.kind, cause: step.hold.cause },
            step.hold.explanation,
          );
        }
      }
      const [out] = await tx
        .update(strategyRuns)
        .set({ book: step.book, nextAt: step.nextAt, holds, ...bump(run) })
        .where(eq(strategyRuns.id, run.id))
        .returning();
      return out;
    });
  }

  /** Clears a hold the system placed itself (fresh prices, an open market). */
  async liftSystemHold(runId: string, kind: SystemHold, job?: StepJob) {
    return lockRun(this.db, runId, undefined, async (tx, run) => {
      if (job) await fenceJob(tx, job, run);
      if (!run.holds.some((h) => h.kind === kind)) return run;
      const { holds } = liftHold(run.holds, kind, 'system');
      const [out] = await tx
        .update(strategyRuns)
        .set({ holds, ...bump(run) })
        .where(eq(strategyRuns.id, run.id))
        .returning();
      await insertEvent(tx, run.id, 'release', { hold: kind }, RELEASED[kind]);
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
      /** The series the decision read, kept with its event. */
      inputs?: DecisionInputs;
    },
    job?: StepJob,
  ) {
    return lockRun(this.db, runId, undefined, async (tx, run) => {
      if (job) await fenceJob(tx, job, run);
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
        .set({
          state: d.state,
          lastDecisionAt: input.at,
          // With the decision, so a step that fails after deciding still shows what it read.
          ...(input.inputs && run.book
            ? {
                book: sql`jsonb_set(${strategyRuns.book}, '{lastDecisionInputs}', ${JSON.stringify(input.inputs)}::jsonb)`,
              }
            : {}),
          ...bump(run),
        })
        .where(eq(strategyRuns.id, run.id))
        .returning();
      // Every decision is in strategy_decisions; the event log keeps the ones that changed something.
      const change = explainChange(previous ?? null, d);
      if (change)
        await insertEvent(
          tx,
          run.id,
          'decision',
          {
            at: input.at.toISOString(),
            targets: d.targets,
            ...(input.inputs ? { inputs: input.inputs } : {}),
          },
          change,
        );
      return out;
    });
  }
}

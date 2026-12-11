import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import type { StrategyRunProposal } from '../../types/strategy-drafts';
import type {
  FindingFacts,
  FindingStatus,
  RunFindingView,
} from '../../types/strategy-watch';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import {
  strategyDecisions,
  strategyEvents,
  strategyFindings,
  strategyWatch,
} from '../database/schema';
import { insertEvent, type Tx } from './run-writes';
import type { Finding, WatchDecision, WatchSkip } from './watch';

export type FindingRow = typeof strategyFindings.$inferSelect;

/** Statuses a finding may move to from each status; anything else is refused. */
export const FINDING_TRANSITIONS: Record<FindingStatus, FindingStatus[]> = {
  open: ['dismissed', 'applied', 'resolved'],
  dismissed: ['resolved'],
  applied: [],
  resolved: [],
};

/** A finding was not in a status that allows the change; someone else moved it first. */
export class FindingTransitionError extends Error {
  constructor(
    readonly findingId: string,
    readonly to: FindingStatus,
  ) {
    super(`finding ${findingId} cannot move to ${to}`);
    this.name = 'FindingTransitionError';
  }
}

const DAY = 86_400_000;
/** Decisions read per watch: enough for the idle check's streak. */
const DECISIONS_READ = 40;
/** Days of skipped buys read per watch: wider than the 10-trading-day window. */
const SKIP_DAYS_READ = 21;

export function findingView(row: FindingRow): RunFindingView {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    facts: row.facts,
    note: row.note,
    noteModel: row.noteModel,
    proposal: row.proposal ?? null,
    openedAt: row.openedAt.toISOString(),
    seenAt: row.seenAt.toISOString(),
  };
}

/**
 * The Watcher's memory (docs/strategy-templates.md, section 10): which day
 * each run was last watched, a lease while a worker watches it, and the
 * findings themselves. Finding statuses move only through `transition`.
 */
@Injectable()
export class StrategyWatchStore {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /**
   * Claims running paper runs not yet watched on `day` (a New York date),
   * for one worker at a time: each claim holds a lease, and a crashed
   * worker's lease simply expires.
   */
  async claimDue(day: string, limit = 10, leaseMs = 10 * 60_000) {
    await this.db.execute(sql`
      INSERT INTO strategy_watch (run_id)
      SELECT id FROM strategy_runs
      WHERE ended_at IS NULL AND mode = 'paper'
      ON CONFLICT (run_id) DO NOTHING`);
    const rows = await this.db.execute<{ run_id: string }>(sql`
      UPDATE strategy_watch SET claimed_until = now() + ${`${leaseMs} milliseconds`}::interval, updated_at = now()
      WHERE run_id IN (
        SELECT w.run_id FROM strategy_watch w
        JOIN strategy_runs r ON r.id = w.run_id
        WHERE r.ended_at IS NULL AND r.mode = 'paper'
          AND (w.watched_on IS NULL OR w.watched_on < ${day}::date)
          AND (w.claimed_until IS NULL OR w.claimed_until < now())
        ORDER BY w.watched_on NULLS FIRST
        LIMIT ${limit}
        FOR UPDATE OF w SKIP LOCKED
      )
      RETURNING run_id`);
    return rows.map((r) => r.run_id);
  }

  /** Marks the run watched for `day` and lets go of the lease. */
  async finish(runId: string, day: string) {
    await this.db
      .update(strategyWatch)
      .set({ watchedOn: day, claimedUntil: null, updatedAt: sql`now()` })
      .where(eq(strategyWatch.runId, runId));
  }

  /** Lets go of the lease without marking the day, so the run is watched again on a later tick. */
  async release(runId: string) {
    await this.db
      .update(strategyWatch)
      .set({ claimedUntil: null, updatedAt: sql`now()` })
      .where(eq(strategyWatch.runId, runId));
  }

  /**
   * Claims running paper runs due a monthly retest on `day`: started at least
   * `everyDays` ago and not retested in that long. Same lease pattern as the
   * daily watch, on its own columns.
   */
  async claimRetest(
    day: string,
    everyDays = 30,
    limit = 5,
    leaseMs = 15 * 60_000,
  ) {
    await this.db.execute(sql`
      INSERT INTO strategy_watch (run_id)
      SELECT id FROM strategy_runs
      WHERE ended_at IS NULL AND mode = 'paper'
      ON CONFLICT (run_id) DO NOTHING`);
    const rows = await this.db.execute<{ run_id: string }>(sql`
      UPDATE strategy_watch SET retest_claimed_until = now() + ${`${leaseMs} milliseconds`}::interval, updated_at = now()
      WHERE run_id IN (
        SELECT w.run_id FROM strategy_watch w
        JOIN strategy_runs r ON r.id = w.run_id
        WHERE r.ended_at IS NULL AND r.mode = 'paper'
          AND r.created_at <= ${day}::date - ${everyDays}::int
          AND (w.retested_on IS NULL OR w.retested_on <= ${day}::date - ${everyDays}::int)
          AND (w.retest_claimed_until IS NULL OR w.retest_claimed_until < now())
          AND (w.retest_next_on IS NULL OR w.retest_next_on <= ${day}::date)
        ORDER BY w.retested_on NULLS FIRST
        LIMIT ${limit}
        FOR UPDATE OF w SKIP LOCKED
      )
      RETURNING run_id`);
    return rows.map((r) => r.run_id);
  }

  /** Marks the run retested on `day` and lets go of the retest lease. */
  async finishRetest(runId: string, day: string) {
    await this.db
      .update(strategyWatch)
      .set({
        retestedOn: day,
        retestClaimedUntil: null,
        retestNextOn: null,
        updatedAt: sql`now()`,
      })
      .where(eq(strategyWatch.runId, runId));
  }

  /**
   * After a failed retest: lets go of the lease and holds the run back until
   * the next day, so a failing test is not started again on the next tick.
   */
  async deferRetest(runId: string, day: string) {
    await this.db
      .update(strategyWatch)
      .set({
        retestClaimedUntil: null,
        retestNextOn: sql`${day}::date + 1`,
        updatedAt: sql`now()`,
      })
      .where(eq(strategyWatch.runId, runId));
  }

  /** A new month's retest still drifts: its numbers, note and change replace the old ones together. */
  async renew(
    findingId: string,
    facts: FindingFacts,
    note: { text: string; model: string },
    proposal: StrategyRunProposal | null,
  ) {
    await this.db
      .update(strategyFindings)
      .set({
        facts,
        note: note.text,
        noteModel: note.model,
        proposal,
        seenAt: sql`now()`,
      })
      .where(
        and(
          eq(strategyFindings.id, findingId),
          eq(strategyFindings.status, 'open'),
        ),
      );
  }

  /** What the checks read: recent decisions and skipped buys, newest first. */
  async history(
    runId: string,
    now: Date,
  ): Promise<{ decisions: WatchDecision[]; skips: WatchSkip[] }> {
    const [decisions, skips] = await Promise.all([
      this.db
        .select({
          at: strategyDecisions.at,
          targets: strategyDecisions.targets,
          checks: strategyDecisions.checks,
        })
        .from(strategyDecisions)
        .where(eq(strategyDecisions.runId, runId))
        .orderBy(desc(strategyDecisions.at))
        .limit(DECISIONS_READ),
      this.db
        .select({ at: strategyEvents.at, payload: strategyEvents.payload })
        .from(strategyEvents)
        .where(
          and(
            eq(strategyEvents.runId, runId),
            eq(strategyEvents.type, 'skip'),
            gte(strategyEvents.at, new Date(+now - SKIP_DAYS_READ * DAY)),
          ),
        )
        .orderBy(desc(strategyEvents.id)),
    ]);
    return {
      decisions,
      skips: skips
        .filter((s) => s.payload.side === 'buy')
        .map((s) => ({
          at: s.at,
          rule: typeof s.payload.rule === 'string' ? s.payload.rule : null,
        })),
    };
  }

  /** Open and dismissed findings: the ones a new watch compares against. */
  async live(runId: string) {
    return this.db
      .select()
      .from(strategyFindings)
      .where(
        and(
          eq(strategyFindings.runId, runId),
          inArray(strategyFindings.status, ['open', 'dismissed']),
        ),
      );
  }

  /** Open findings, newest first, for the run page and the chat agent. */
  async open(runId: string) {
    const rows = await this.db
      .select()
      .from(strategyFindings)
      .where(
        and(
          eq(strategyFindings.runId, runId),
          eq(strategyFindings.status, 'open'),
        ),
      )
      .orderBy(desc(strategyFindings.openedAt));
    return rows.map(findingView);
  }

  /** The finding, locked in `tx` until it commits, so its status cannot move underneath an apply. */
  async lock(tx: Tx, findingId: string, runId: string) {
    const [row] = await tx
      .select()
      .from(strategyFindings)
      .where(
        and(
          eq(strategyFindings.id, findingId),
          eq(strategyFindings.runId, runId),
        ),
      )
      .for('update');
    return row ?? null;
  }

  async get(findingId: string, runId: string) {
    const [row] = await this.db
      .select()
      .from(strategyFindings)
      .where(
        and(
          eq(strategyFindings.id, findingId),
          eq(strategyFindings.runId, runId),
        ),
      );
    return row ?? null;
  }

  /**
   * Records a new finding and its timeline event together. Returns null when
   * the run already has a live finding of this kind (another worker got there).
   */
  async openFinding(
    runId: string,
    finding: Finding,
    note: { text: string; model: string },
    proposal: StrategyRunProposal | null,
  ) {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(strategyFindings)
        .values({
          runId,
          kind: finding.kind,
          facts: finding.facts,
          note: note.text,
          noteModel: note.model,
          proposal,
        })
        .onConflictDoNothing()
        .returning();
      if (!row) return null;
      await insertEvent(
        tx,
        runId,
        'watch',
        { finding: row.id, kind: finding.kind, proposal: proposal !== null },
        note.text,
      );
      return row;
    });
  }

  /** The finding still holds: keep its facts current. */
  async refresh(findingId: string, facts: FindingFacts) {
    await this.db
      .update(strategyFindings)
      .set({ facts, seenAt: sql`now()` })
      .where(eq(strategyFindings.id, findingId));
  }

  /**
   * The only way a finding's status changes: the row moves only from a status
   * that allows `to`, so two callers can never both apply or dismiss it.
   */
  async transition(findingId: string, to: FindingStatus, tx?: Tx) {
    const from = (Object.keys(FINDING_TRANSITIONS) as FindingStatus[]).filter(
      (s) => FINDING_TRANSITIONS[s].includes(to),
    );
    const closes = to === 'applied' || to === 'resolved';
    const [row] = await (tx ?? this.db)
      .update(strategyFindings)
      .set({ status: to, ...(closes ? { closedAt: sql`now()` } : {}) })
      .where(
        and(
          eq(strategyFindings.id, findingId),
          inArray(strategyFindings.status, from),
        ),
      )
      .returning();
    if (!row) throw new FindingTransitionError(findingId, to);
    return row;
  }
}

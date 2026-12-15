// Durable scheduling for strategy paper runs (`src/strategies/run-jobs.store.ts`).
import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { strategyRuns, strategyVersions } from './strategies.schema';

export type RunJobStatus =
  'queued' | 'running' | 'done' | 'failed' | 'superseded';

/** How a finished job ended; `strategy_run_jobs_outcome_check` lists the same values. */
export type RunJobOutcome =
  | 'stepped'
  | 'held'
  | 'closed'
  | 'missing_data'
  | 'limit_stop'
  | 'ended'
  | 'rules_changed'
  | 'retries_exhausted';

/** What a step got through, saved with each of its writes. */
export interface RunJobCheckpoint {
  /** The last write the step committed. */
  phase?: 'summary' | 'decided' | 'saved' | 'stopped';
  /** The decision the step applied, if any. */
  decisionAt?: string | null;
  /** Assets (and the index) whose daily closes or quotes were unavailable or empty. */
  missing?: string[];
  fills?: number;
  skips?: number;
}

/** One step of one paper run, claimed by run, rule version and 15-minute window. */
export const strategyRunJobs = pgTable(
  'strategy_run_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .references(() => strategyRuns.id)
      .notNull(),
    versionId: uuid('version_id')
      .references(() => strategyVersions.id)
      .notNull(),
    paramsRevision: integer('params_revision').notNull(),
    windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
    status: text('status').$type<RunJobStatus>().notNull().default('queued'),
    outcome: text('outcome').$type<RunJobOutcome>(),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    availableAt: timestamp('available_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    leaseToken: uuid('lease_token'),
    leaseOwner: text('lease_owner'),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    checkpoint: jsonb('checkpoint')
      .$type<RunJobCheckpoint>()
      .notNull()
      .default({}),
    /** Error class name only; messages can carry provider URLs. */
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex('strategy_run_jobs_window_key').on(
      t.runId,
      t.versionId,
      t.paramsRevision,
      t.windowStart,
    ),
    uniqueIndex('strategy_run_jobs_active_key')
      .on(t.runId)
      .where(sql`status IN ('queued', 'running')`),
    index('strategy_run_jobs_run').on(t.runId, t.createdAt),
  ],
);

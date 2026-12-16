// Strategy templates, their paper runs and Oren's agent-loop records
// (`src/strategies`, `src/agent-loop`).
import {
  bigint,
  bigserial,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  AssetRef,
  Check,
  DecisionInputs,
  GateReport,
  PaperRunBook,
  RunLimitsDoc,
  HoldKind,
  ParamSchema,
  Params,
  StrategyState,
  RunHold,
  StrategyAuthorKind,
  VersionAuthoring,
  VersionStatus,
} from '../../types/strategies';
import type { StrategyRunProposal } from '../../types/strategy-drafts';
import type {
  WhatIfKind,
  WhatIfOutcome,
  WhatIfStatus,
} from '../../types/strategy-what-if';
import type {
  FindingFacts,
  FindingKind,
  FindingStatus,
} from '../../types/strategy-watch';
import type {
  StrategyDraftProgress,
  StrategyDraftStatus,
} from '../../types/strategy-drafts';

/** Strategy templates (docs/strategy-templates.md). */
export const strategies = pgTable(
  'strategies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    authorKind: text('author_kind').$type<StrategyAuthorKind>().notNull(),
    ownerId: text('owner_id'),
    /** Stable name for Oren's built-ins, such as `market-switch`. */
    slug: text('slug').unique(),
    name: text('name').notNull(),
    summary: text('summary').notNull().default(''),
    thesis: text('thesis'),
    visibility: text('visibility')
      .$type<'private' | 'public'>()
      .notNull()
      .default('private'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index('strategies_owner').on(t.ownerId)],
);

/** Immutable once written (a trigger refuses changes to code, schema and gate report). */
export const strategyVersions = pgTable(
  'strategy_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    strategyId: uuid('strategy_id')
      .references(() => strategies.id)
      .notNull(),
    version: integer('version').notNull(),
    source: text('source').notNull(),
    sha256: text('sha256').notNull(),
    paramsSchema: jsonb('params_schema').$type<ParamSchema>().notNull(),
    changelog: text('changelog').notNull().default(''),
    authoring: jsonb('authoring').$type<VersionAuthoring>(),
    gateReport: jsonb('gate_report').$type<GateReport>(),
    status: text('status').$type<VersionStatus>().notNull().default('draft'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex('strategy_versions_strategy_id_version_key').on(
      t.strategyId,
      t.version,
    ),
    uniqueIndex('strategy_versions_strategy_id_sha256_key').on(
      t.strategyId,
      t.sha256,
    ),
  ],
);

export const strategyRuns = pgTable(
  'strategy_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: text('owner_id').notNull(),
    wallet: text('wallet'),
    /** The agent's name, 1 to 40 characters; null shows the strategy's name. */
    name: text('name'),
    /** Pinned: a run changes version only when its owner accepts a new one. */
    versionId: uuid('version_id')
      .references(() => strategyVersions.id)
      .notNull(),
    mode: text('mode').$type<'paper' | 'live'>().notNull(),
    assets: jsonb('assets').$type<string[]>().notNull(),
    params: jsonb('params').$type<Params>().notNull(),
    paramsRevision: integer('params_revision').notNull().default(1),
    /** The limits document; enforced by the server, never read by the strategy. */
    limits: jsonb('limits').$type<RunLimitsDoc>().notNull(),
    /** Paper runs: cash, positions, peak and trading costs. */
    book: jsonb('book').$type<PaperRunBook>(),
    /** Each ticker's resolved asset and traded mint, fixed at the start. */
    refs: jsonb('refs').$type<Record<string, AssetRef>>(),
    nextAt: timestamp('next_at', { withTimezone: true }),
    holds: jsonb('holds').$type<RunHold[]>().notNull().default([]),
    /** The strategy's state, handed to its next decision. */
    state: jsonb('state').$type<StrategyState>(),
    lastDecisionAt: timestamp('last_decision_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    revision: integer('revision').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index('strategy_runs_owner').on(t.ownerId)],
);

export const strategyDecisions = pgTable(
  'strategy_decisions',
  {
    runId: uuid('run_id')
      .references(() => strategyRuns.id)
      .notNull(),
    at: timestamp('at', { withTimezone: true }).notNull(),
    versionId: uuid('version_id')
      .references(() => strategyVersions.id)
      .notNull(),
    paramsRevision: integer('params_revision').notNull(),
    /** sha256 of the exact context the strategy saw. */
    contextDigest: text('context_digest').notNull(),
    targets: jsonb('targets').$type<Record<string, number>>().notNull(),
    checks: jsonb('checks').$type<Check[]>().notNull(),
    stateIn: jsonb('state_in').$type<StrategyState>(),
    stateOut: jsonb('state_out').$type<StrategyState>(),
  },
  (t) => [primaryKey({ columns: [t.runId, t.at] })],
);

export type StrategyEventType =
  | 'created'
  | 'params'
  | 'limits'
  | 'hold'
  | 'release'
  | 'decision'
  | 'order'
  | 'fill'
  | 'skip'
  | 'summary'
  | 'watch'
  | 'ended';

export const strategyEvents = pgTable(
  'strategy_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    runId: uuid('run_id')
      .references(() => strategyRuns.id)
      .notNull(),
    at: timestamp('at', { withTimezone: true }).defaultNow().notNull(),
    type: text('type').$type<StrategyEventType>().notNull(),
    payload: jsonb('payload')
      .$type<
        Record<string, unknown> & { hold?: HoldKind; inputs?: DecisionInputs }
      >()
      .notNull()
      .default({}),
    /** What happened, which rule, what changes it next, built from recorded checks. */
    explanation: text('explanation').notNull(),
  },
  (t) => [index('strategy_events_run').on(t.runId, t.id)],
);

/**
 * What each fill and skipped order would have done the other way, at daily
 * closes after it. Statuses move only through `StrategyWhatIfStore`.
 */
export const strategyWhatIfs = pgTable(
  'strategy_what_ifs',
  {
    eventId: bigint('event_id', { mode: 'number' })
      .primaryKey()
      .references(() => strategyEvents.id, { onDelete: 'cascade' }),
    runId: uuid('run_id')
      .references(() => strategyRuns.id)
      .notNull(),
    kind: text('kind').$type<WhatIfKind>().notNull(),
    side: text('side').$type<'buy' | 'sell'>().notNull(),
    asset: text('asset').notNull(),
    usdcRaw: bigint('usdc_raw', { mode: 'bigint' }).notNull(),
    eventAt: timestamp('event_at', { withTimezone: true }).notNull(),
    status: text('status').$type<WhatIfStatus>().notNull().default('open'),
    baseSession: date('base_session', { mode: 'string' }),
    baseClose: doublePrecision('base_close'),
    outcomes: jsonb('outcomes').$type<WhatIfOutcome[]>().notNull().default([]),
    checkedAt: timestamp('checked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index('strategy_what_ifs_run').on(t.runId, t.eventAt)],
);

/**
 * Agent runs (`src/agent-loop`): one row per run of Oren's own agent loop,
 * with stop reason and usage. Strategy authoring omits private transcripts
 * and tool arguments from its audit copy.
 */
export const agentRuns = pgTable(
  'agent_runs',
  {
    /** Run id; a subagent's is its parent's id plus a suffix. */
    id: text('id').primaryKey(),
    /** What the run is for, such as `strategy_author` or `smoke`. */
    kind: text('kind').notNull(),
    ownerId: text('owner_id'),
    /** Provider and model, such as `cencori/gpt-5.5`. */
    model: text('model').notNull(),
    promptVersion: text('prompt_version'),
    status: text('status')
      .$type<'running' | 'done'>()
      .notNull()
      .default('running'),
    stopReason: text('stop_reason'),
    ok: boolean('ok'),
    error: text('error'),
    turns: integer('turns').notNull().default(0),
    toolCalls: integer('tool_calls').notNull().default(0),
    usage: jsonb('usage').$type<Record<string, unknown>>(),
    output: jsonb('output').$type<unknown>(),
    messages: jsonb('messages').$type<unknown[]>(),
    meta: jsonb('meta').$type<Record<string, unknown>>().notNull().default({}),
    startedAt: timestamp('started_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
  },
  (t) => [
    index('agent_runs_kind_started').on(t.kind, t.startedAt),
    index('agent_runs_owner').on(t.ownerId),
  ],
);

export const agentTurns = pgTable(
  'agent_turns',
  {
    runId: text('run_id')
      .references(() => agentRuns.id)
      .notNull(),
    turn: integer('turn').notNull(),
    servedModel: text('served_model'),
    /** The full turn record: usage, timing, retries, tool calls. */
    record: jsonb('record').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [primaryKey({ columns: [t.runId, t.turn] })],
);

/** Strategy drafts from chat (migration 0044): one thesis written into code in the background. */
export const strategyDrafts = pgTable(
  'strategy_drafts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: text('owner_id').notNull(),
    threadId: text('thread_id'),
    thesis: text('thesis').notNull(),
    assets: jsonb('assets').$type<string[]>().notNull(),
    cadence: text('cadence'),
    revisesVersionId: uuid('revises_version_id').references(
      () => strategyVersions.id,
    ),
    status: text('status')
      .$type<StrategyDraftStatus>()
      .notNull()
      .default('drafting'),
    reason: text('reason'),
    versionId: uuid('version_id').references(() => strategyVersions.id),
    agentRunId: text('agent_run_id'),
    authorModel: text('author_model').notNull(),
    progress: jsonb('progress').$type<StrategyDraftProgress>(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    heartbeatAt: timestamp('heartbeat_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    discardedAt: timestamp('discarded_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index('strategy_drafts_owner_created').on(t.ownerId, t.createdAt)],
);

/** The Watcher's schedule per run (migration 0055): last watched day and a worker lease. */
export const strategyWatch = pgTable('strategy_watch', {
  runId: uuid('run_id')
    .primaryKey()
    .references(() => strategyRuns.id),
  watchedOn: date('watched_on', { mode: 'string' }),
  claimedUntil: timestamp('claimed_until', { withTimezone: true }),
  /** New York day of the last finished monthly retest. */
  retestedOn: date('retested_on', { mode: 'string' }),
  retestClaimedUntil: timestamp('retest_claimed_until', { withTimezone: true }),
  /** After a failed retest, the earliest New York day to try again. */
  retestNextOn: date('retest_next_on', { mode: 'string' }),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/** What the Watcher found on a run; statuses move only through `StrategyWatchStore`. */
export const strategyFindings = pgTable(
  'strategy_findings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .references(() => strategyRuns.id)
      .notNull(),
    kind: text('kind').$type<FindingKind>().notNull(),
    status: text('status').$type<FindingStatus>().notNull().default('open'),
    facts: jsonb('facts').$type<FindingFacts>().notNull(),
    note: text('note').notNull(),
    noteModel: text('note_model').notNull(),
    proposal: jsonb('proposal').$type<StrategyRunProposal>(),
    openedAt: timestamp('opened_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    seenAt: timestamp('seen_at', { withTimezone: true }).defaultNow().notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (t) => [index('strategy_findings_run').on(t.runId, t.openedAt)],
);

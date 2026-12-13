// Two-week strategy tests on paper money (`src/strategies/strategy-tests.*`).
import {
  date,
  doublePrecision,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  Params,
  StrategyTestResult,
  StrategyTestStatus,
  TestAssetSource,
} from '../../types/strategies';
import { strategyVersions } from './strategies.schema';

export const strategyTests = pgTable(
  'strategy_tests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: text('owner_id').notNull(),
    versionId: uuid('version_id')
      .references(() => strategyVersions.id)
      .notNull(),
    assets: jsonb('assets').$type<string[]>().notNull(),
    params: jsonb('params').$type<Params>().notNull(),
    startingUsd: doublePrecision('starting_usd').notNull(),
    windowStart: date('window_start', { mode: 'string' }),
    windowEnd: date('window_end', { mode: 'string' }),
    sources: jsonb('sources').$type<TestAssetSource[]>().notNull().default([]),
    status: text('status')
      .$type<StrategyTestStatus>()
      .notNull()
      .default('running'),
    result: jsonb('result').$type<StrategyTestResult>(),
    summary: text('summary'),
    /** The model that wrote the summary, or `template` for the deterministic one. */
    summaryModel: text('summary_model'),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    recoveredAt: timestamp('recovered_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    index('strategy_tests_owner_created').on(t.ownerId, t.createdAt),
    index('strategy_tests_version_created').on(t.versionId, t.createdAt),
  ],
);

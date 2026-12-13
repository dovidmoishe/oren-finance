// Versioned mandates (`src/strategies/mandates`, migration 0063): what an owner
// approved an agent to do on paper or in research. Never live.
import {
  bigint,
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
import type { Params } from '../../../types/strategies';
import { strategyVersions } from '../../database/strategies.schema';
import type {
  MandateJobStatus,
  MandateMode,
  MandatePermission,
  MandateStatus,
  MandateVersionStatus,
} from './mandates.types';

export const strategyMandates = pgTable(
  'strategy_mandates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: text('owner_id').notNull(),
    name: text('name').notNull(),
    status: text('status').$type<MandateStatus>().notNull().default('pending'),
    /** The approved version jobs run under; a job pinned to another is stale. */
    activeVersion: integer('active_version'),
    revision: integer('revision').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => [index('strategy_mandates_owner').on(t.ownerId, t.createdAt)],
);

export const strategyMandateVersions = pgTable(
  'strategy_mandate_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    mandateId: uuid('mandate_id')
      .references(() => strategyMandates.id, { onDelete: 'cascade' })
      .notNull(),
    version: integer('version').notNull(),
    status: text('status')
      .$type<MandateVersionStatus>()
      .notNull()
      .default('proposed'),
    mode: text('mode').$type<MandateMode>().notNull().default('research'),
    permissions: text('permissions')
      .array()
      .$type<MandatePermission[]>()
      .notNull(),
    strategyVersionId: uuid('strategy_version_id')
      .references(() => strategyVersions.id)
      .notNull(),
    assets: jsonb('assets').$type<string[]>().notNull(),
    params: jsonb('params').$type<Params>().notNull(),
    dailyInferenceMicros: bigint('daily_inference_micros', {
      mode: 'bigint',
    }).notNull(),
    dailyLossMicros: bigint('daily_loss_micros', { mode: 'bigint' }).notNull(),
    cadenceSeconds: integer('cadence_seconds').notNull(),
    maxConcurrent: integer('max_concurrent').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    proposalExpiresAt: timestamp('proposal_expires_at', {
      withTimezone: true,
    }).notNull(),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex('strategy_mandate_versions_mandate_id_version_key').on(
      t.mandateId,
      t.version,
    ),
    uniqueIndex('strategy_mandate_versions_one_approved')
      .on(t.mandateId)
      .where(sql`${t.status} = 'approved'`),
  ],
);

export const strategyMandateJobs = pgTable(
  'strategy_mandate_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    mandateId: uuid('mandate_id')
      .references(() => strategyMandates.id, { onDelete: 'cascade' })
      .notNull(),
    mandateVersion: integer('mandate_version').notNull(),
    ownerId: text('owner_id').notNull(),
    permission: text('permission').$type<MandatePermission>().notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    status: text('status')
      .$type<MandateJobStatus>()
      .notNull()
      .default('running'),
    reservedMicros: bigint('reserved_micros', { mode: 'bigint' }).notNull(),
    costMicros: bigint('cost_micros', { mode: 'bigint' }),
    lossMicros: bigint('loss_micros', { mode: 'bigint' }).notNull().default(0n),
    leaseUntil: timestamp('lease_until', { withTimezone: true }).notNull(),
    failure: text('failure'),
    startedAt: timestamp('started_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('strategy_mandate_jobs_mandate_id_idempotency_key_key').on(
      t.mandateId,
      t.idempotencyKey,
    ),
    index('strategy_mandate_jobs_started').on(t.mandateId, t.startedAt),
  ],
);

export type MandateRow = typeof strategyMandates.$inferSelect;
export type MandateVersionRow = typeof strategyMandateVersions.$inferSelect;
export type MandateJobRow = typeof strategyMandateJobs.$inferSelect;

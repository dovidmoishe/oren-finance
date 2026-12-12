// Paper trading lab tables (`src/paper`). Postgres keeps the simulated books
// and their evidence; no real money moves through them.
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  PaperBook,
  PaperJournalEntry,
  PaperQuoteTerms,
  PaperStrategy,
} from '../../types/paper';

import type {
  MarketBook,
  AiAccountId,
  MarketRound,
  ScreenRow,
  SwitchReading,
} from '../../types/paper-market';

const marketScreenColumns = () => ({
  epoch: integer('epoch').primaryKey(),
  capturedAt: timestamp('captured_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  universe: jsonb('universe').$type<ScreenRow[]>().notNull(),
  /** The scan's market switch reading; null for scans before it was recorded. */
  market: jsonb('market').$type<SwitchReading>(),
});
const marketAccountColumns = () => ({
  startedAt: timestamp('started_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  epoch: integer('epoch').default(-1).notNull(),
  revision: integer('revision').default(0).notNull(),
  lastError: text('last_error'),
  nextAt: timestamp('next_at', { withTimezone: true }).defaultNow().notNull(),
  state: jsonb('state').$type<MarketBook>().notNull(),
  rounds: jsonb('rounds').$type<MarketRound[]>().default([]).notNull(),
});

export const paperMarketScreens = pgTable(
  'paper_market_screens',
  marketScreenColumns(),
);
export const paperMarketAccounts = pgTable('paper_market_accounts', {
  policy: text('policy').primaryKey(),
  ...marketAccountColumns(),
});
export const paperAiScreens = pgTable(
  'paper_ai_screens',
  marketScreenColumns(),
);
export const paperAiAccounts = pgTable('paper_ai_accounts', {
  accountId: text('account_id').$type<AiAccountId>().primaryKey(),
  ...marketAccountColumns(),
});

export const paperRuns = pgTable(
  'paper_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: text('owner_id').notNull(),
    assetId: text('asset_id').notNull(),
    strategy: text('strategy').$type<PaperStrategy>().notNull(),
    mint: text('mint').notNull(),
    active: boolean('active').notNull().default(true),
    book: jsonb('book').$type<PaperBook>().notNull(),
    liquidationEquityUsdcRaw: text('liquidation_equity_usdc_raw'),
    valuedAt: timestamp('valued_at', { withTimezone: true }).defaultNow(),
    lastBar: bigint('last_bar', { mode: 'number' }),
    revision: integer('revision').notNull().default(0),
    nextAt: timestamp('next_at', { withTimezone: true }).defaultNow().notNull(),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex('paper_runs_owner_asset_strategy').on(
      t.ownerId,
      t.assetId,
      t.strategy,
    ),
    index('paper_runs_due')
      .on(t.nextAt)
      .where(sql`${t.active}`),
  ],
);

export const paperEvents = pgTable(
  'paper_events',
  {
    runId: uuid('run_id')
      .references(() => paperRuns.id)
      .notNull(),
    barTime: bigint('bar_time', { mode: 'number' }).notNull(),
    observedAt: timestamp('observed_at', { withTimezone: true }).notNull(),
    evidence: jsonb('evidence').$type<PaperJournalEntry>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.runId, t.barTime] })],
);

/** Base units as an exact decimal string (USDC raw or token raw). */
const raw = (name: string, precision = 30) =>
  numeric(name, { precision, scale: 0 });

/** One virtual account per user for paper orders (`src/paper/orders`). */
export const paperAccounts = pgTable('paper_accounts', {
  ownerId: text('owner_id').primaryKey(),
  cashUsdcRaw: raw('cash_usdc_raw').notNull(),
  startingUsdcRaw: raw('starting_usdc_raw').notNull(),
  costModel: text('cost_model').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const paperHoldings = pgTable(
  'paper_holdings',
  {
    ownerId: text('owner_id')
      .notNull()
      .references(() => paperAccounts.ownerId, { onDelete: 'cascade' }),
    mint: text('mint').notNull(),
    assetId: text('asset_id').notNull(),
    ticker: text('ticker').notNull(),
    quantityRaw: raw('quantity_raw', 40).notNull(),
    costUsdcRaw: raw('cost_usdc_raw').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.mint] }),
    // One holding per stock, so a later buy never splits it across two mints.
    uniqueIndex('paper_holdings_owner_asset').on(t.ownerId, t.assetId),
  ],
);

export const paperOrders = pgTable(
  'paper_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => paperAccounts.ownerId, { onDelete: 'cascade' }),
    idempotencyKey: text('idempotency_key'),
    /** What was asked (side, asset, amount); a reused key must ask the same. */
    requestKey: text('request_key').notNull(),
    side: text('side', { enum: ['buy', 'sell'] }).notNull(),
    assetId: text('asset_id').notNull(),
    ticker: text('ticker').notNull(),
    mint: text('mint').notNull(),
    inputRaw: raw('input_raw', 40).notNull(),
    outputRaw: raw('output_raw', 40).notNull(),
    feeUsdcRaw: raw('fee_usdc_raw').notNull(),
    cashAfterUsdcRaw: raw('cash_after_usdc_raw').notNull(),
    quote: jsonb('quote').$type<PaperQuoteTerms>().notNull(),
    costModel: text('cost_model').notNull(),
    explanation: text('explanation').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex('paper_orders_owner_idempotency')
      .on(t.ownerId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    index('paper_orders_owner_created').on(t.ownerId, t.createdAt.desc()),
  ],
);

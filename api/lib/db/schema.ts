import { relations, sql } from 'drizzle-orm';

import {
  index,
  integer,
  jsonb,
  boolean,
  bigint,
  bigserial,
  primaryKey,
  date,
  numeric,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type {
  WrappedKind,
  WrappedPrivateStats,
  WrappedStats,
} from '../../types/wrapped';

import type {
  PaperBook,
  PaperJournalEntry,
  PaperStrategy,
} from '../../types/paper';

import type {
  MarketBook,
  AiAccountId,
  MarketRound,
  ScreenRow,
  SwitchReading,
} from '../../types/paper-market';

import type {
  AssetRef,
  Check,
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
      .$type<Record<string, unknown> & { hold?: HoldKind }>()
      .notNull()
      .default({}),
    /** What happened, which rule, what changes it next, built from recorded checks. */
    explanation: text('explanation').notNull(),
  },
  (t) => [index('strategy_events_run').on(t.runId, t.id)],
);

/** Retired manual ATA subsidy audit history. Preserve existing rows; no runtime writes. */
export const ataRentSponsorships = pgTable(
  'ata_rent_sponsorships',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: text('user_id').notNull(),
    wallet: text('wallet').notNull(),
    mint: text('mint').notNull(),
    status: text('status')
      .$type<'reserved' | 'sponsored' | 'failed'>()
      .notNull()
      .default('reserved'),
    /** Conservative rent + network fee reservation, retained even on uncertain failure. */
    lamports: numeric('lamports', { precision: 20, scale: 0 }).notNull(),
    signature: text('signature'),
    failureReason: text('failure_reason'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    sponsoredAt: timestamp('sponsored_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('ata_rent_wallet_mint_unique').on(table.wallet, table.mint),
    index('ata_rent_user_idx').on(table.userId),
    index('ata_rent_created_idx').on(table.createdAt),
  ],
);

/** Durable approval state only; chain confirmations remain the financial ledger. */
export const tradeApprovals = pgTable(
  'trade_approvals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: text('user_id').notNull(),
    wallet: text('wallet').notNull(),
    walletId: text('wallet_id').notNull(),
    kind: text('kind').notNull(),
    referenceId: text('reference_id').notNull(),
    executionId: uuid('execution_id').notNull(),
    transaction: text('transaction').notNull(),
    signedTransaction: text('signed_transaction'),
    signature: text('signature'),
    status: text('status').notNull().default('prepared'),
    details: jsonb('details').$type<Record<string, unknown>>().notNull(),
    feeLamports: text('fee_lamports').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('trade_approval_reference').on(
      table.userId,
      table.wallet,
      table.kind,
      table.referenceId,
    ),
    uniqueIndex('trade_approval_wallet_inflight')
      .on(table.wallet)
      .where(sql`${table.status} IN ('signing', 'signed')`),
  ],
);

/** Durable OAuth provider state. Identifiers are HMACed by the adapter. */
export const mcpOauthObjects = pgTable(
  'mcp_oauth_objects',
  {
    key: text('key').primaryKey(),
    model: text('model').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    uidHash: text('uid_hash'),
    userCodeHash: text('user_code_hash'),
    grantId: text('grant_id'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
  },
  (table) => [
    index('mcp_oauth_uid_idx').on(table.model, table.uidHash),
    index('mcp_oauth_user_code_idx').on(table.model, table.userCodeHash),
    index('mcp_oauth_grant_idx').on(table.model, table.grantId),
    index('mcp_oauth_expiry_idx').on(table.expiresAt),
  ],
);

/** Browser-approved OAuth connections. A token is usable only while this row is active. */
export const mcpConnections = pgTable(
  'mcp_connections',
  {
    grantId: text('grant_id').primaryKey(),
    clientId: text('client_id').notNull(),
    userId: text('user_id').notNull(),
    walletId: text('wallet_id').notNull(),
    wallet: text('wallet').notNull(),
    scopes: text('scopes').notNull().default('oren.read'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [index('mcp_connections_user_idx').on(table.userId)],
);

/** Agent buy requests are application intents; no signature or route is stored here. */
export const mcpTradeIntents = pgTable(
  'mcp_trade_intents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    grantId: text('grant_id').notNull(),
    clientId: text('client_id').notNull(),
    userId: text('user_id').notNull(),
    wallet: text('wallet').notNull(),
    assetId: text('asset_id').notNull(),
    ticker: text('ticker').notNull(),
    approvalId: uuid('approval_id'),
    side: text('side').$type<'buy' | 'sell'>().notNull().default('buy'),
    stockMint: text('stock_mint'),
    amountUsd: numeric('amount_usd', { precision: 18, scale: 6 }),
    amountShares: numeric('amount_shares', { precision: 30, scale: 12 }),
    maxInRaw: text('max_in_raw'),
    minOutRaw: text('min_out_raw'),
    mode: text('mode')
      .$type<'browser' | 'delegated'>()
      .notNull()
      .default('browser'),
    status: text('status')
      .$type<'prepared' | 'executing' | 'submitted' | 'confirmed' | 'failed'>()
      .notNull()
      .default('prepared'),
    delegationId: uuid('delegation_id').references(
      () => mcpTradeDelegations.id,
    ),
    idempotencyKey: text('idempotency_key'),
    referenceValueUsd: numeric('reference_value_usd', {
      precision: 18,
      scale: 6,
    }),
    quotedProceedsUsd: numeric('quoted_proceeds_usd', {
      precision: 18,
      scale: 6,
    }),
    reviewedTerms: jsonb('reviewed_terms').$type<Record<string, unknown>>(),
    executionError: text('execution_error'),
    slippageBps: integer('slippage_bps').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index('mcp_trade_intents_owner_idx').on(table.userId, table.id)],
);

/** User opt-in and verified Privy signer policy for bounded chat trades. */
export const mcpTradeDelegations = pgTable(
  'mcp_trade_delegations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: text('user_id').notNull(),
    walletId: text('wallet_id').notNull(),
    wallet: text('wallet').notNull(),
    status: text('status')
      .$type<'pending_signer' | 'active' | 'revoked' | 'expired'>()
      .notNull()
      .default('pending_signer'),
    signerId: text('signer_id').notNull(),
    policyId: text('policy_id').notNull(),
    policyHash: text('policy_hash').notNull(),
    policyTier: smallint('policy_tier').notNull(),
    perTradeLimitUsd: numeric('per_trade_limit_usd', {
      precision: 18,
      scale: 6,
    }).notNull(),
    dailyLimitUsd: numeric('daily_limit_usd', {
      precision: 18,
      scale: 6,
    }).notNull(),
    maxSlippageBps: integer('max_slippage_bps').notNull(),
    allowSell: boolean('allow_sell').notNull().default(false),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokeReason: text('revoke_reason'),
  },
  (table) => [
    uniqueIndex('mcp_delegation_wallet_open_idx')
      .on(table.walletId)
      .where(sql`${table.status} IN ('pending_signer', 'active')`),
    index('mcp_delegation_owner_idx').on(table.userId, table.walletId),
  ],
);

/** API-owned browser terms: the gate role cannot create or change these. */
export const mcpApiTradeGrants = pgTable('mcp_api_trade_grants', {
  id: uuid('id').primaryKey(),
  userId: text('user_id').notNull(),
  walletId: text('wallet_id').notNull(),
  wallet: text('wallet').notNull(),
  signerId: text('signer_id').notNull(),
  policyId: text('policy_id').notNull(),
  perTradeLimitUsd: numeric('per_trade_limit_usd', {
    precision: 18,
    scale: 6,
  }).notNull(),
  dailyLimitUsd: numeric('daily_limit_usd', {
    precision: 18,
    scale: 6,
  }).notNull(),
  maxSlippageBps: integer('max_slippage_bps').notNull(),
  allowSell: boolean('allow_sell').notNull(),
  status: text('status')
    .$type<'pending' | 'active' | 'revoked'>()
    .notNull()
    .default('pending'),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  activatedAt: timestamp('activated_at', { withTimezone: true }),
});

/** Append-only API budget and exact-request claim. No gate-writable foreign keys. */
export const mcpApiTradeAuthorizations = pgTable(
  'mcp_api_trade_authorizations',
  {
    intentId: uuid('intent_id').primaryKey(),
    delegationId: uuid('delegation_id')
      .notNull()
      .references(() => mcpApiTradeGrants.id),
    executionId: uuid('execution_id').notNull().unique(),
    idempotencyKey: text('idempotency_key').notNull(),
    canonicalRequestBase64: text('canonical_request_base64').notNull(),
    amountUsd: numeric('amount_usd', { precision: 18, scale: 6 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index('mcp_api_authorizations_grant_idx').on(table.delegationId)],
);

/** A reserved amount remains charged until confirmation or definite failure. */
export const mcpBudgetReservations = pgTable(
  'mcp_budget_reservations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    delegationId: uuid('delegation_id')
      .notNull()
      .references(() => mcpTradeDelegations.id),
    intentId: uuid('intent_id')
      .notNull()
      .references(() => mcpTradeIntents.id),
    amountUsd: numeric('amount_usd', { precision: 18, scale: 6 }).notNull(),
    status: text('status')
      .$type<'reserved' | 'consumed' | 'released'>()
      .notNull()
      .default('reserved'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    settledAt: timestamp('settled_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('mcp_budget_intent_idx').on(table.intentId),
    index('mcp_budget_window_idx')
      .on(table.delegationId, table.createdAt)
      .where(sql`${table.status} IN ('reserved', 'consumed')`),
  ],
);

/** Exact Privy request and signed bytes retained for idempotent reconciliation. */
export const mcpDelegatedExecutions = pgTable(
  'mcp_delegated_executions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    intentId: uuid('intent_id')
      .notNull()
      .references(() => mcpTradeIntents.id),
    idempotencyKey: text('idempotency_key').notNull(),
    state: text('state')
      .$type<
        | 'challenged'
        | 'signing'
        | 'signed'
        | 'broadcast'
        | 'confirmed'
        | 'failed'
        | 'pending'
      >()
      .notNull()
      .default('challenged'),
    unsignedTransaction: text('unsigned_transaction').notNull(),
    privyRequest: jsonb('privy_request')
      .$type<Record<string, unknown>>()
      .notNull(),
    requestExpiresAt: timestamp('request_expires_at', {
      withTimezone: true,
    }).notNull(),
    signedTransaction: text('signed_transaction'),
    chainSignature: text('chain_signature'),
    lastValidBlockHeight: integer('last_valid_block_height'),
    errorCode: text('error_code'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('mcp_delegated_execution_intent_idx').on(table.intentId),
  ],
);

/** Redacted lifecycle records; no token, raw error, or transaction bytes. */
export const mcpAuditEvents = pgTable(
  'mcp_audit_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: text('user_id').notNull(),
    walletId: text('wallet_id'),
    grantId: text('grant_id'),
    delegationId: uuid('delegation_id').references(
      () => mcpTradeDelegations.id,
    ),
    intentId: uuid('intent_id').references(() => mcpTradeIntents.id),
    eventType: text('event_type').notNull(),
    details: jsonb('details')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('mcp_audit_user_idx').on(table.userId, table.createdAt),
    index('mcp_audit_grant_idx').on(table.grantId, table.createdAt),
  ],
);

/**
 * Postgres is Oren's application memory — not the financial ledger.
 * Required: portfolio_snapshots, stock_signals, executions, vault_positions
 * Optional: agent_threads, agent_messages, cached_news
 *
 * Equity registry / market data remains authoritative in Tokens API. Postgres
 * may keep short-lived read-through caches for responsive application reads.
 */

export const executionTypeEnum = pgEnum('execution_type', [
  'stock_purchase',
  'stock_sale',
  'basket_purchase',
  'lock',
  'unlock',
  'limit_buy',
  'limit_sell',
  'limit_cancel',
]);

export const limitOrderStatusEnum = pgEnum('limit_order_status', [
  'open',
  'filled',
  'cancelled',
  'expired',
  'failed',
  'awaiting_signature',
]);

export const limitOrderSideEnum = pgEnum('limit_order_side', ['buy', 'sell']);

export const executionStatusEnum = pgEnum('execution_status', [
  'preparing',
  'awaiting_signature',
  'submitted',
  'confirming',
  'confirmed',
  'failed',
]);

export const executionFeatureEnum = pgEnum('execution_feature', [
  'direct',
  'agent',
  'basket',
  'copy_trade',
  'limit_order',
]);

export const tradeSideEnum = pgEnum('trade_side', ['buy', 'sell']);

export const executionJobKindEnum = pgEnum('execution_job_kind', [
  'swap_fill',
  'limit_fill',
  'dune_sync',
]);

export const executionJobStatusEnum = pgEnum('execution_job_status', [
  'pending',
  'processing',
  'retry',
  'completed',
  'dead',
]);

export const agentMessageRoleEnum = pgEnum('agent_message_role', [
  'user',
  'assistant',
  'tool',
  'system',
]);

export const portfolioSnapshots = pgTable(
  'portfolio_snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    walletAddress: text('wallet_address').notNull(),
    timestamp: timestamp('timestamp', { withTimezone: true })
      .defaultNow()
      .notNull(),
    totalValueUsd: numeric('total_value_usd', {
      precision: 20,
      scale: 8,
    }).notNull(),
    availableValueUsd: numeric('available_value_usd', {
      precision: 20,
      scale: 8,
    }).notNull(),
    lockedValueUsd: numeric('locked_value_usd', {
      precision: 20,
      scale: 8,
    }).notNull(),
    positionsJson: jsonb('positions_json').notNull().default([]),
  },
  (table) => [
    index('portfolio_snapshots_wallet_timestamp_idx').on(
      table.walletAddress,
      table.timestamp,
    ),
  ],
);

export const stockSignals = pgTable(
  'stock_signals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assetId: text('asset_id').notNull(),
    ticker: text('ticker').notNull(),
    momentum7d: numeric('momentum_7d', { precision: 20, scale: 8 }).notNull(),
    momentum30d: numeric('momentum_30d', { precision: 20, scale: 8 }).notNull(),
    volatility30d: numeric('volatility_30d', {
      precision: 20,
      scale: 8,
    }).notNull(),
    volumeTrend: numeric('volume_trend', { precision: 20, scale: 8 }).notNull(),
    rsi14: numeric('rsi_14', { precision: 20, scale: 8 }).notNull(),
    sma20: numeric('sma_20', { precision: 20, scale: 8 }).notNull(),
    sma50: numeric('sma_50', { precision: 20, scale: 8 }).notNull(),
    liquidityScore: numeric('liquidity_score', {
      precision: 20,
      scale: 8,
    }).notNull(),
    activityScore: numeric('activity_score', {
      precision: 20,
      scale: 8,
    }).notNull(),
    opportunityScore: numeric('opportunity_score', {
      precision: 5,
      scale: 2,
    }).notNull(),
    calculatedAt: timestamp('calculated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('stock_signals_asset_id_idx').on(table.assetId),
    index('stock_signals_ticker_idx').on(table.ticker),
    index('stock_signals_opportunity_score_idx').on(table.opportunityScore),
  ],
);

/** Cached stock discovery data. Tokens remains the upstream source of truth. */
export const cachedStocks = pgTable(
  'cached_stocks',
  {
    sectorId: text('sector_id'),
    alertVariants: jsonb('alert_variants')
      .$type<Array<{ mint: string; symbol: string }>>()
      .notNull()
      .default([]),
    assetId: text('asset_id').primaryKey(),
    ticker: text('ticker').notNull(),
    name: text('name').notNull(),
    category: text('category').notNull(),
    logo: text('logo'),
    price: numeric('price', { precision: 24, scale: 8 }),
    priceChange24h: numeric('price_change_24h', { precision: 20, scale: 8 }),
    volume24h: numeric('volume_24h', { precision: 28, scale: 8 }),
    liquidity: numeric('liquidity', { precision: 28, scale: 8 }),
    sortRank: integer('sort_rank').notNull(),
    cachedAt: timestamp('cached_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('cached_stocks_sort_rank_idx').on(table.sortRank),
    index('cached_stocks_ticker_idx').on(table.ticker),
    index('cached_stocks_expires_at_idx').on(table.expiresAt),
  ],
);

export const traderProfiles = pgTable(
  'trader_profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    walletAddress: text('wallet_address').notNull(),
    slug: text('slug').notNull(),
    displayName: text('display_name').notNull(),
    avatarUrl: text('avatar_url'),
    bio: text('bio'),
    isPublic: boolean('is_public').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('trader_profiles_wallet_address_idx').on(table.walletAddress),
    uniqueIndex('trader_profiles_slug_idx').on(table.slug),
    index('trader_profiles_is_public_idx').on(table.isPublic),
  ],
);

export const executions = pgTable(
  'executions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    walletAddress: text('wallet_address').notNull(),
    type: executionTypeEnum('type').notNull(),
    assetId: text('asset_id'),
    ticker: text('ticker'),
    tokenMint: text('token_mint'),
    inputAsset: text('input_asset'),
    outputAsset: text('output_asset'),
    amount: numeric('amount', { precision: 40, scale: 18 }),
    amountUsd: numeric('amount_usd', { precision: 20, scale: 8 }),
    provider: text('provider'),
    platformFeeBps: integer('platform_fee_bps'),
    platformFeeAmountRaw: text('platform_fee_amount_raw'),
    platformFeeMint: text('platform_fee_mint'),
    featureSource: executionFeatureEnum('feature_source')
      .notNull()
      .default('direct'),
    transactionSignature: text('transaction_signature'),
    status: executionStatusEnum('status').notNull().default('preparing'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
  },
  (table) => [
    index('executions_wallet_created_at_idx').on(
      table.walletAddress,
      table.createdAt,
    ),
    index('executions_status_idx').on(table.status),
    index('executions_asset_id_idx').on(table.assetId),
    uniqueIndex('executions_transaction_signature_idx').on(
      table.transactionSignature,
    ),
  ],
);

/** Verified Oren-routed stock/USDC fills. Public volume is aggregated only. */
export const tradeFills = pgTable(
  'trade_fills',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    executionId: uuid('execution_id').references(() => executions.id),
    orderKey: text('order_key'),
    transactionSignature: text('transaction_signature').notNull(),
    fillIndex: integer('fill_index').notNull().default(0),
    walletAddress: text('wallet_address').notNull(),
    assetId: text('asset_id').notNull(),
    ticker: text('ticker').notNull(),
    tokenMint: text('token_mint').notNull(),
    side: tradeSideEnum('side').notNull(),
    stockAmount: numeric('stock_amount', {
      precision: 40,
      scale: 18,
    }).notNull(),
    usdNotional: numeric('usd_notional', { precision: 28, scale: 8 }).notNull(),
    executionPriceUsd: numeric('execution_price_usd', {
      precision: 28,
      scale: 8,
    }).notNull(),
    featureSource: executionFeatureEnum('feature_source').notNull(),
    provider: text('provider').notNull(),
    slot: numeric('slot', { precision: 20, scale: 0 }).notNull(),
    blockTime: timestamp('block_time', { withTimezone: true }).notNull(),
    verifiedAt: timestamp('verified_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('trade_fills_signature_asset_fill_idx').on(
      table.transactionSignature,
      table.assetId,
      table.fillIndex,
    ),
    index('trade_fills_asset_time_idx').on(table.assetId, table.blockTime),
    index('trade_fills_side_time_idx').on(table.side, table.blockTime),
    index('trade_fills_feature_time_idx').on(
      table.featureSource,
      table.blockTime,
    ),
  ],
);

/** Durable Postgres outbox. Workers lease rows; user requests never await RPC/Dune. */
export const executionJobs = pgTable(
  'execution_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    kind: executionJobKindEnum('kind').notNull(),
    dedupeKey: text('dedupe_key').notNull(),
    executionId: uuid('execution_id').references(() => executions.id),
    orderKey: text('order_key'),
    transactionSignature: text('transaction_signature'),
    status: executionJobStatusEnum('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    availableAt: timestamp('available_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    lastError: text('last_error'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('execution_jobs_dedupe_key_idx').on(table.dedupeKey),
    index('execution_jobs_status_available_idx').on(
      table.status,
      table.availableAt,
    ),
  ],
);

export const vaultPositions = pgTable(
  'vault_positions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    lockAddress: text('lock_address').notNull(),
    owner: text('owner').notNull(),
    mint: text('mint').notNull(),
    assetId: text('asset_id'),
    ticker: text('ticker'),
    amount: numeric('amount', { precision: 40, scale: 18 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    unlockAt: timestamp('unlock_at', { withTimezone: true }).notNull(),
    transactionSignature: text('transaction_signature').notNull(),
    indexedAt: timestamp('indexed_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('vault_positions_lock_address_idx').on(table.lockAddress),
    index('vault_positions_owner_idx').on(table.owner),
    index('vault_positions_asset_id_idx').on(table.assetId),
    index('vault_positions_unlock_at_idx').on(table.unlockAt),
  ],
);

/** Jupiter Trigger V1 orders indexed for app memory (Jupiter remains ledger). */
export const limitOrders = pgTable(
  'limit_orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    walletAddress: text('wallet_address').notNull(),
    orderKey: text('order_key').notNull(),
    side: limitOrderSideEnum('side').notNull(),
    assetId: text('asset_id'),
    ticker: text('ticker'),
    inputMint: text('input_mint').notNull(),
    outputMint: text('output_mint').notNull(),
    makingAmount: numeric('making_amount', {
      precision: 40,
      scale: 18,
    }).notNull(),
    takingAmount: numeric('taking_amount', {
      precision: 40,
      scale: 18,
    }).notNull(),
    limitPriceUsd: numeric('limit_price_usd', {
      precision: 20,
      scale: 8,
    }).notNull(),
    amountUsd: numeric('amount_usd', { precision: 20, scale: 8 }),
    status: limitOrderStatusEnum('status').notNull().default('open'),
    basis: text('basis'),
    openSignature: text('open_signature'),
    closeSignature: text('close_signature'),
    expiredAt: timestamp('expired_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('limit_orders_order_key_idx').on(table.orderKey),
    index('limit_orders_wallet_created_at_idx').on(
      table.walletAddress,
      table.createdAt,
    ),
    index('limit_orders_status_idx').on(table.status),
    index('limit_orders_asset_id_idx').on(table.assetId),
  ],
);

export const agentThreads = pgTable(
  'agent_threads',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    walletAddress: text('wallet_address').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('agent_threads_wallet_address_idx').on(table.walletAddress),
  ],
);

export const agentMessages = pgTable(
  'agent_messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    threadId: uuid('thread_id')
      .notNull()
      .references(() => agentThreads.id, { onDelete: 'cascade' }),
    role: agentMessageRoleEnum('role').notNull(),
    content: text('content').notNull(),
    toolName: text('tool_name'),
    toolPayload: jsonb('tool_payload'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('agent_messages_thread_id_created_at_idx').on(
      table.threadId,
      table.createdAt,
    ),
  ],
);

/** Saved research is user-owned app memory, not a financial position record. */
export const savedResearch = pgTable(
  'saved_research',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: text('user_id').notNull(),
    assetId: text('asset_id').notNull(),
    note: text('note').notNull(),
    snapshot: jsonb('snapshot')
      .$type<import('../../types/research').ResearchSnapshot>()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('saved_research_user_asset_idx').on(
      table.userId,
      table.assetId,
    ),
  ],
);

export const researchUsage = pgTable(
  'research_usage',
  {
    bucket: text('bucket').notNull(),
    windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
    count: integer('count').notNull().default(0),
  },
  (table) => [
    uniqueIndex('research_usage_bucket_window_idx').on(
      table.bucket,
      table.windowStart,
    ),
  ],
);

export const researchEvents = pgTable(
  'research_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: text('user_id').notNull(),
    assetId: text('asset_id').notNull(),
    kind: text('kind').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('research_events_kind_created_idx').on(table.kind, table.createdAt),
  ],
);

/** User feedback and support requests; the team reads and resolves these. */
export const feedbackTickets = pgTable(
  'feedback_tickets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: text('user_id').notNull(),
    walletAddress: text('wallet_address').notNull(),
    email: text('email'),
    kind: text('kind').notNull(),
    subject: text('subject').notNull(),
    message: text('message').notNull(),
    page: text('page'),
    status: text('status').notNull().default('open'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('feedback_tickets_user_created_idx').on(
      table.userId,
      table.createdAt,
    ),
    index('feedback_tickets_status_created_idx').on(
      table.status,
      table.createdAt,
    ),
  ],
);

/** Optional short-lived news cache — not a Tokens API mirror. */
export const userPreferences = pgTable('user_preferences', {
  userId: text('user_id').primaryKey(),
  sectors: text('sectors').array().notNull(),
  morningBrief: boolean('morning_brief').notNull(),
  breakingNews: boolean('breaking_news').notNull(),
  briefTime: text('brief_time').notNull(),
  timeZone: text('time_zone').notNull(),
  briefDueAt: timestamp('brief_due_at', { withTimezone: true }),
  briefWallet: text('brief_wallet'),
  briefWalletSince: timestamp('brief_wallet_since', { withTimezone: true }),
});

export const cachedNews = pgTable(
  'cached_news',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assetId: text('asset_id'),
    headline: text('headline').notNull(),
    source: text('source'),
    summary: text('summary'),
    url: text('url'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    payload: jsonb('payload'),
    cachedAt: timestamp('cached_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('cached_news_asset_id_idx').on(table.assetId),
    index('cached_news_expires_at_idx').on(table.expiresAt),
  ],
);

/** Revocable read or import permission. This is not trade authority or full admin. */
export const growthAccessGrants = pgTable(
  'growth_access_grants',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    permission: text('permission').$type<'marketing.bot.read'>().notNull(),
    principalKind: text('principal_kind').$type<'marketing_bot'>().notNull(),
    tokenHash: text('token_hash').notNull(),
    label: text('label').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [uniqueIndex('growth_access_token_hash_idx').on(table.tokenHash)],
);

/** Short-lived page requests. Reports do not read this table's identifiers. */
export const growthPageviews = pgTable(
  'growth_pageviews',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    ingestedAt: timestamp('ingested_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    path: text('path').notNull(),
    visitorHash: text('visitor_hash').notNull(),
    sessionHash: text('session_hash').notNull(),
    visitorStability: text('visitor_stability')
      .$type<'durable' | 'day'>()
      .notNull(),
    utmSource: text('utm_source'),
    utmMedium: text('utm_medium'),
    utmCampaign: text('utm_campaign'),
    utmContent: text('utm_content'),
    utmTerm: text('utm_term'),
    referrerHost: text('referrer_host'),
    /** ISO 3166-1 alpha-2 from the request address, which is not stored. */
    country: text('country'),
    source: text('source').$type<'beacon' | 'caddy'>().notNull(),
    ingestKey: text('ingest_key').notNull().unique(),
    excluded: boolean('excluded').notNull().default(false),
    excludeReason: text('exclude_reason'),
  },
  (table) => [index('growth_pageviews_occurred_idx').on(table.occurredAt)],
);

export const growthDailyMetrics = pgTable(
  'growth_daily_metrics',
  {
    day: date('day').notNull(),
    timezone: text('timezone').$type<'UTC' | 'Africa/Lagos'>().notNull(),
    grain: text('grain')
      .$type<'site' | 'path' | 'campaign' | 'country' | 'referrer'>()
      .notNull(),
    dimension: text('dimension').notNull().default(''),
    source: text('source').$type<'beacon' | 'caddy'>().notNull(),
    pageviews: integer('pageviews').notNull(),
    sessions: integer('sessions').notNull(),
    dailyUniques: integer('daily_uniques').notNull(),
    frozen: boolean('frozen').notNull().default(false),
    rolledAt: timestamp('rolled_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('growth_daily_metrics_pk').on(
      table.day,
      table.timezone,
      table.grain,
      table.source,
      table.dimension,
    ),
  ],
);

export const growthVisitors = pgTable('growth_visitors', {
  visitorHash: text('visitor_hash').primaryKey(),
  firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull(),
  stability: text('stability').$type<'durable' | 'day'>().notNull(),
});

export const growthSessions = pgTable('growth_sessions', {
  sessionHash: text('session_hash').primaryKey(),
  visitorHash: text('visitor_hash').notNull(),
  firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull(),
});

export const growthFunnelEvents = pgTable(
  'growth_funnel_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    eventType: text('event_type').notNull(),
    accountHash: text('account_hash'),
    sessionHash: text('session_hash'),
    sourceId: text('source_id').notNull(),
    lane: text('lane'),
    toolName: text('tool_name'),
    slot: text('slot'),
    utmSource: text('utm_source'),
    utmMedium: text('utm_medium'),
    utmCampaign: text('utm_campaign'),
    utmContent: text('utm_content'),
    utmTerm: text('utm_term'),
    isFirst: boolean('is_first').notNull().default(false),
  },
  (table) => [
    uniqueIndex('growth_funnel_events_source_idx').on(
      table.eventType,
      table.sourceId,
    ),
    index('growth_funnel_events_time_idx').on(table.occurredAt),
    uniqueIndex('growth_funnel_first_research_idx')
      .on(table.accountHash)
      .where(sql`${table.eventType} = 'research_success' AND ${table.isFirst}`),
    uniqueIndex('growth_funnel_first_mcp_stock_idx')
      .on(table.accountHash)
      .where(
        sql`${table.eventType} = 'mcp_stock_context' AND ${table.isFirst}`,
      ),
  ],
);

export const growthAttributionTouches = pgTable(
  'growth_attribution_touches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    subjectKind: text('subject_kind').$type<'visitor' | 'account'>().notNull(),
    subjectHash: text('subject_hash').notNull(),
    touch: text('touch').$type<'first' | 'last'>().notNull(),
    touchedAt: timestamp('touched_at', { withTimezone: true }).notNull(),
    utmSource: text('utm_source'),
    utmMedium: text('utm_medium'),
    utmCampaign: text('utm_campaign'),
    utmContent: text('utm_content'),
    utmTerm: text('utm_term'),
    path: text('path'),
  },
  (table) => [
    uniqueIndex('growth_attribution_subject_idx').on(
      table.subjectKind,
      table.subjectHash,
      table.touch,
    ),
  ],
);

export const growthImportBatches = pgTable('growth_import_batches', {
  id: uuid('id').defaultRandom().primaryKey(),
  schemaVersion: text('schema_version').notNull(),
  sourceSystem: text('source_system').notNull(),
  provenance: text('provenance').notNull(),
  verification: text('verification').notNull(),
  contentHash: text('content_hash').notNull().unique(),
  timezone: text('timezone').notNull(),
  importedAt: timestamp('imported_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const growthImportObservations = pgTable(
  'growth_import_observations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => growthImportBatches.id),
    snapshotId: text('snapshot_id').notNull(),
    metric: text('metric').notNull(),
    family: text('family').notNull(),
    grain: text('grain').notNull(),
    periodStart: timestamp('period_start', { withTimezone: true }),
    periodEnd: timestamp('period_end', { withTimezone: true }),
    day: date('day'),
    value: numeric('value', { precision: 20, scale: 4 }),
    coverage: text('coverage').notNull(),
    usableInTotals: boolean('usable_in_totals').notNull().default(false),
    usableAsWindow: boolean('usable_as_window').notNull().default(false),
    dimensions: jsonb('dimensions')
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    notes: text('notes').notNull().default(''),
  },
  (table) => [
    uniqueIndex('growth_import_obs_key_idx').on(
      table.batchId,
      table.snapshotId,
      table.metric,
    ),
    index('growth_import_obs_metric_idx').on(table.metric, table.day),
  ],
);

export const growthCheckpoints = pgTable('growth_checkpoints', {
  name: text('name').primaryKey(),
  cursorAt: timestamp('cursor_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  lockOwner: text('lock_owner'),
  identitiesExact: boolean('identities_exact').notNull().default(true),
});

export const growthCoverage = pgTable('growth_coverage', {
  source: text('source').$type<'beacon' | 'caddy'>().primaryKey(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  notes: text('notes'),
});

/** Separate from Privy users. Passwords are scrypt hashes only. */
export const adminAccounts = pgTable(
  'admin_accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    isMaster: boolean('is_master').notNull().default(false),
    status: text('status').$type<'invited' | 'active' | 'revoked'>().notNull(),
    mustChangePassword: boolean('must_change_password').notNull().default(true),
    tempPasswordExpiresAt: timestamp('temp_password_expires_at', {
      withTimezone: true,
    }),
    tempPasswordUsedAt: timestamp('temp_password_used_at', {
      withTimezone: true,
    }),
    passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdBy: uuid('created_by'),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [uniqueIndex('admin_accounts_email_idx').on(table.email)],
);

export const adminPermissions = pgTable(
  'admin_permissions',
  {
    accountId: uuid('account_id')
      .notNull()
      .references(() => adminAccounts.id, { onDelete: 'cascade' }),
    permission: text('permission').notNull(),
  },
  (table) => [
    uniqueIndex('admin_permissions_pk').on(table.accountId, table.permission),
  ],
);

export const adminSessions = pgTable('admin_sessions', {
  idHash: text('id_hash').primaryKey(),
  accountId: uuid('account_id')
    .notNull()
    .references(() => adminAccounts.id, { onDelete: 'cascade' }),
  csrfHash: text('csrf_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
});

export const adminLoginAttempts = pgTable(
  'admin_login_attempts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    subjectHash: text('subject_hash').notNull(),
    succeeded: boolean('succeeded').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('admin_login_attempts_subject_idx').on(
      table.subjectHash,
      table.createdAt,
    ),
  ],
);

export const adminAuditEvents = pgTable('admin_audit_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  actorId: uuid('actor_id'),
  action: text('action').notNull(),
  targetId: uuid('target_id'),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  metadata: jsonb('metadata')
    .$type<Record<string, string>>()
    .notNull()
    .default({}),
});

/**
 * Official market events. Phase 1 holds US macro releases (family 'macro');
 * company events come later. App memory only: the publishing agencies stay
 * the record. There is deliberately no consensus column.
 */
export const marketEvents = pgTable(
  'market_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    family: text('family')
      .$type<'macro' | 'company'>()
      .notNull()
      .default('macro'),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    country: text('country').notNull().default('US'),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
    timePrecision: text('time_precision')
      .$type<'date' | 'datetime'>()
      .notNull(),
    dateStatus: text('date_status')
      .$type<'scheduled' | 'released' | 'cancelled'>()
      .notNull()
      .default('scheduled'),
    previous: numeric('previous'),
    actual: numeric('actual'),
    unit: text('unit'),
    source: text('source').notNull(),
    sourceEventId: text('source_event_id').notNull(),
    sourceUrl: text('source_url').notNull(),
    fetchedAt: timestamp('fetched_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    raw: jsonb('raw').$type<Record<string, unknown>>().notNull().default({}),
  },
  (table) => [
    uniqueIndex('market_events_source_event_idx').on(
      table.source,
      table.sourceEventId,
    ),
    index('market_events_scheduled_at_idx').on(table.scheduledAt),
  ],
);

/** One row per sync job: a lease so a second API process skips, plus last results. */
export const marketEventSyncState = pgTable('market_event_sync_state', {
  job: text('job').primaryKey(),
  leaseOwner: text('lease_owner'),
  leaseUntil: timestamp('lease_until', { withTimezone: true }),
  lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
  lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
  lastErrorCode: text('last_error_code'),
});

export const agentThreadsRelations = relations(agentThreads, ({ many }) => ({
  messages: many(agentMessages),
}));

export const agentMessagesRelations = relations(agentMessages, ({ one }) => ({
  thread: one(agentThreads, {
    fields: [agentMessages.threadId],
    references: [agentThreads.id],
  }),
}));

/**
 * Email waitlist for upcoming features. A sign-up counts only once the email is confirmed;
 * early access goes out in batches by `createdAt`.
 */
export const waitlistSignups = pgTable(
  'waitlist_signups',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    list: text('list').notNull().default('autonomous'),
    email: text('email').notNull(),
    source: text('source').notNull().default('web'),
    consentVersion: text('consent_version').notNull(),
    status: text('status').notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    confirmationSentAt: timestamp('confirmation_sent_at', {
      withTimezone: true,
    }),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    unsubscribedAt: timestamp('unsubscribed_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('waitlist_signups_list_email_idx').on(table.list, table.email),
    index('waitlist_signups_list_status_created_idx').on(
      table.list,
      table.status,
      table.createdAt,
    ),
  ],
);

/**
 * Which Gloam private account belongs to which user and wallet. App memory
 * only: the address is public on chain, and no key or balance is stored.
 */
export const privateAccounts = pgTable(
  'private_accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: text('user_id').notNull(),
    wallet: text('wallet').notNull(),
    accountIndex: integer('account_index').notNull().default(0),
    privateAddress: text('private_address').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('private_accounts_user_wallet_index_idx').on(
      table.userId,
      table.wallet,
      table.accountIndex,
    ),
    uniqueIndex('private_accounts_private_address_idx').on(
      table.privateAddress,
    ),
  ],
);

/**
 * Agent runs (`src/agent-loop`): one row per run of Oren's own agent loop,
 * with its stop reason, usage and full transcript, so every model turn and
 * tool call stays on record after the gateway's logs expire.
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

/**
 * Oren Wrapped: one card per wallet per year, built from the wallet's on-chain history.
 * Postgres keeps only the computed card; Solana stays the record of the trades.
 */
export const wrappedCards = pgTable(
  'wrapped_cards',
  {
    id: text('id').primaryKey(),
    /** Collector number, in the order Wrapped cards were made. */
    serial: integer('serial').generatedAlwaysAsIdentity().notNull().unique(),
    privyUserId: text('privy_user_id').notNull(),
    wallet: text('wallet').notNull(),
    year: integer('year').notNull(),
    status: text('status')
      .$type<'building' | 'ready' | 'empty' | 'failed'>()
      .notNull()
      .default('building'),
    /** Transactions read so far by the running build. */
    scanned: integer('scanned').notNull().default(0),
    /** Transactions the build will read, once the history is paged. */
    total: integer('total'),
    /** The running build's token: progress and results from any other build are ignored. */
    buildId: text('build_id'),
    /** Which view the owner chose to show. */
    kind: text('kind').$type<WrappedKind>().notNull().default('stocks'),
    /** The tokenized-stock view; null when the wallet traded no stocks. */
    stats: jsonb('stats').$type<WrappedStats>(),
    private: jsonb('private').$type<WrappedPrivateStats>(),
    /** The crypto view; null when the wallet traded no crypto. */
    cryptoStats: jsonb('crypto_stats').$type<WrappedStats>(),
    cryptoPrivate: jsonb('crypto_private').$type<WrappedPrivateStats>(),
    shareAmounts: boolean('share_amounts').notNull().default(false),
    /** The owner agreed to this card being featured on the Wrapped page. Off until they do. */
    allowFeaturing: boolean('allow_featuring').notNull().default(false),
    name: text('name'),
    username: text('username'),
    avatarUrl: text('avatar_url'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('wrapped_cards_active_wallet_year_idx')
      .on(table.wallet, table.year)
      .where(sql`${table.deletedAt} IS NULL`),
    index('wrapped_cards_privy_user_idx').on(
      table.privyUserId,
      table.createdAt,
    ),
    index('wrapped_cards_ready_year_idx')
      .on(table.year)
      .where(sql`${table.status} = 'ready' AND ${table.deletedAt} IS NULL`),
  ],
);

/**
 * Wrapped cards picked for the Wrapped page, by hand or later by analysis. A pick names
 * the view to show, a section to group it in, its order, an optional public headline and
 * an internal note on why. Only cards whose owner allowed featuring are ever shown, and a
 * pick can be time-boxed. Deleting a card removes its picks.
 */
export const wrappedFeatured = pgTable(
  'wrapped_featured',
  {
    id: integer('id').generatedAlwaysAsIdentity().primaryKey(),
    cardId: text('card_id')
      .notNull()
      .references(() => wrappedCards.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<WrappedKind>().notNull(),
    year: integer('year').notNull(),
    section: text('section').notNull().default('featured'),
    position: integer('position').notNull().default(0),
    /** Public headline, e.g. "Never sold a share". */
    title: text('title'),
    /** Internal: why it was picked, or the analysis that picked it. Never served. */
    note: text('note'),
    startsAt: timestamp('starts_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    /** Who picked it: an admin id, or the name of the analysis job. */
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('wrapped_featured_card_kind_section_idx').on(
      table.cardId,
      table.kind,
      table.section,
    ),
    index('wrapped_featured_year_section_idx').on(
      table.year,
      table.section,
      table.position,
    ),
  ],
);

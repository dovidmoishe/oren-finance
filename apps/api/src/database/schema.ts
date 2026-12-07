import { relations, sql } from 'drizzle-orm';

import {
  index,
  check,
  bigint,
  unique,
  integer,
  jsonb,
  boolean,
  date,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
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
import type { XCardBasketPlan } from '../../types/x-card';
import { strategyRuns } from './strategies.schema';

/** Payout states of a weekly reward award. Transitions live in rewards/payout-states.ts. */
export type RewardPayoutStatus =
  'unclaimed' | 'claimed' | 'signed' | 'unconfirmed' | 'failed' | 'paid';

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
    status: text('status')
      .$type<
        'prepared' | 'signing' | 'signed' | 'submitted' | 'confirmed' | 'failed'
      >()
      .notNull()
      .default('prepared'),
    details: jsonb('details').$type<Record<string, unknown>>().notNull(),
    feeLamports: text('fee_lamports').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('reward_approval_execution_idx').on(table.executionId, table.wallet),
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

/** API-verified definite failures; they no longer count against the API budget. */
export const mcpApiTradeFailures = pgTable('mcp_api_trade_failures', {
  intentId: uuid('intent_id')
    .primaryKey()
    .references(() => mcpApiTradeAuthorizations.intentId),
  chainSignature: text('chain_signature').notNull(),
  reason: text('reason').$type<'chain_failure'>().notNull(),
  verifiedAt: timestamp('verified_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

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
    index('reward_delegated_signature_idx')
      .on(table.chainSignature)
      .where(sql`${table.chainSignature} is not null`),
    uniqueIndex('mcp_delegated_execution_intent_idx').on(table.intentId),
    index('mcp_delegated_execution_waiting_idx')
      .on(table.updatedAt)
      .where(
        sql`${table.state} IN ('challenged', 'signing', 'pending', 'signed', 'broadcast')`,
      ),
  ],
);

/** Single-row out-of-band switch. Only the admin role writes it. */
export const signingControls = pgTable('signing_controls', {
  id: smallint('id').primaryKey().default(1),
  delegatedSigningHalted: boolean('delegated_signing_halted')
    .notNull()
    .default(false),
  reason: text('reason'),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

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
  'x_card',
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
    rewardUserId: text('reward_user_id'),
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
    /** Quote the prepared transaction came from; confirm looks it up here after a restart. */
    quoteId: text('quote_id'),
    /** Exact unsigned transaction the wallet was asked to sign. */
    preparedTransaction: text('prepared_transaction'),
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
    index('executions_quote_id_idx')
      .on(table.quoteId)
      .where(sql`${table.quoteId} IS NOT NULL`),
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
    /** Catalog id (src/agent/models/catalog.ts) of the model that wrote an assistant message. */
    model: text('model'),
    /** The agent (paper run) a user message tagged, or that answered as an assistant message. */
    agentRunId: uuid('agent_run_id').references(() => strategyRuns.id, {
      onDelete: 'set null',
    }),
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
  /** Opt-in email receipts for confirmed trades from receiptWallets. */
  tradeReceipts: boolean('trade_receipts').notNull().default(false),
  /** The account's Solana wallets, refreshed whenever preferences are saved. */
  receiptWallets: text('receipt_wallets').array().notNull().default([]),
  /** Chat model catalog id (`src/agent/models/catalog.ts`); null is the default. */
  agentModel: text('agent_model'),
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
      .$type<
        | 'site'
        | 'path'
        | 'campaign'
        | 'country'
        | 'referrer'
        | 'page_referrer'
        | 'landing'
        | 'route'
        | 'route_referrer'
      >()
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
    uniqueIndex('wrapped_cards_active_owner_wallet_year_idx')
      .on(table.wallet, table.year)
      .where(
        sql`${table.deletedAt} IS NULL AND ${table.privyUserId} <> 'did:oren:wrapped-lookup'`,
      ),
    uniqueIndex('wrapped_cards_active_lookup_wallet_year_idx')
      .on(table.wallet, table.year)
      .where(
        sql`${table.deletedAt} IS NULL AND ${table.privyUserId} = 'did:oren:wrapped-lookup'`,
      ),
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

/**
 * Distinct wallets a client address has opened Wrapped for. The address is stored
 * as a hash, and rows older than a day are deleted on the next lookup.
 */
export const wrappedAddressLookups = pgTable(
  'wrapped_address_lookups',
  {
    ipHash: text('ip_hash').notNull(),
    wallet: text('wallet').notNull(),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.ipHash, table.wallet] }),
    index('wrapped_address_lookups_seen_idx').on(table.seenAt),
  ],
);

/** One row per pasted-address scan, so the hourly budget survives a restart. */
export const wrappedLookupScans = pgTable(
  'wrapped_lookup_scans',
  {
    id: integer('id').generatedAlwaysAsIdentity().primaryKey(),
    startedAt: timestamp('started_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index('wrapped_lookup_scans_started_idx').on(table.startedAt)],
);

/**
 * Shared client limiter hits (api/src/abuse): one row per bucket a request
 * charged. `key` is `<kind>:<hmac hex>`; raw client values are never stored.
 */
export const clientLimitHits = pgTable(
  'client_limit_hits',
  {
    id: integer('id').generatedAlwaysAsIdentity().primaryKey(),
    action: text('action').notNull(),
    key: text('key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('client_limit_hits_action_key_created_idx').on(
      table.action,
      table.key,
      table.createdAt,
    ),
    index('client_limit_hits_created_idx').on(table.createdAt),
  ],
);

export * from './paper.schema';
export * from './strategies.schema';
export * from './strategy-tests.schema';

/** One stock in an X card: a tradable stock and the theme from the posts behind it. */
export interface XCardPickRow {
  assetId: string;
  ticker: string;
  name: string;
  logo?: string;
  /** Short phrase about what the person posts, never about the stock. */
  theme?: string;
  posts: number;
}

/**
 * Shareable "your timeline in stocks" cards, made for a typed X username. Posts are
 * read once and never stored; only the X identity shown on the card and the picks
 * are kept. A posts card is the handle's card (one active per X account and per
 * lowercased username); an interests card has no X account and is never replaced.
 * The migration also checks `(source = 'posts') = (x_user_id IS NOT NULL)`.
 */
export const xCards = pgTable(
  'x_cards',
  {
    id: text('id').primaryKey(),
    /** The card's collector number, in the order cards were made (replaced ones keep theirs). */
    serial: integer('serial').generatedAlwaysAsIdentity().notNull().unique(),
    /** The Oren account that made it, when the visitor was signed in. Never ownership of the handle. */
    createdBy: text('created_by'),
    /** X's stable user id; null only on interests cards. */
    xUserId: text('x_user_id'),
    xUsername: text('x_username').notNull(),
    xName: text('x_name').notNull(),
    avatarUrl: text('avatar_url'),
    label: text('label'),
    picks: jsonb('picks').$type<XCardPickRow[]>().notNull(),
    /** How the picks split into a basket, chosen once when the card is made. Null on older cards. */
    basket: jsonb('basket').$type<XCardBasketPlan>(),
    postsRead: integer('posts_read').notNull(),
    /** "posts" when read from X, "interests" when the person picked three interests instead. */
    source: text('source')
      .$type<'posts' | 'interests'>()
      .notNull()
      .default('posts'),
    /** The card whose link this person came from, for referral counts. */
    referredBy: text('referred_by'),
    postClicks: integer('post_clicks').notNull().default(0),
    shareClicks: integer('share_clicks').notNull().default(0),
    downloads: integer('downloads').notNull().default(0),
    linkCopies: integer('link_copies').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('x_cards_referred_by_idx')
      .on(table.referredBy)
      .where(sql`${table.referredBy} IS NOT NULL`),
    uniqueIndex('x_cards_active_x_user_idx')
      .on(table.xUserId)
      .where(sql`${table.deletedAt} IS NULL AND ${table.source} = 'posts'`),
    uniqueIndex('x_cards_active_username_idx')
      .on(sql`lower(${table.xUsername})`)
      .where(sql`${table.deletedAt} IS NULL AND ${table.source} = 'posts'`),
    index('x_cards_x_user_idx').on(table.xUserId, table.createdAt),
    index('x_cards_created_idx').on(table.createdAt),
    index('x_cards_wall_idx')
      .on(table.serial)
      .where(sql`${table.deletedAt} IS NULL AND ${table.source} = 'posts'`),
  ],
);

/**
 * X handles whose owners opted out of cards (migration 0054 also checks the value is
 * a lowercased X username). An opted-out handle is never read from X and gets no card.
 */
export const xCardOptouts = pgTable(
  'x_card_optouts',
  {
    usernameLower: text('username_lower').primaryKey(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index('x_card_optouts_created_idx').on(table.createdAt)],
);

/**
 * X accounts whose posts card an opt-out deleted. The opt-out follows the account to
 * any new handle: no card is stored for it and its old card links show nothing.
 */
export const xCardOptoutAccounts = pgTable('x_card_optout_accounts', {
  xUserId: text('x_user_id').primaryKey(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/**
 * One paid X read attempt and its estimated spend, for the daily spend cap. The row
 * is written before X is called; it is removed only when X refused the read without
 * billing it.
 */
export const xApiReads = pgTable(
  'x_api_reads',
  {
    id: integer('id').generatedAlwaysAsIdentity().primaryKey(),
    /** The signed-in Oren account that asked, if any. */
    privyUserId: text('privy_user_id'),
    /** The lowercased username asked for: X's id isn't known until X answers. */
    xUsername: text('x_username').notNull(),
    profiles: integer('profiles').notNull(),
    posts: integer('posts').notNull(),
    usd: numeric('usd', { precision: 10, scale: 4 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index('x_api_reads_created_idx').on(table.createdAt)],
);

/**
 * X accounts that have ever made a card, written with their first card. Its primary
 * key is why a referral counts at most once per X account, however often it remakes.
 */
export const xCardAccounts = pgTable('x_card_accounts', {
  xUserId: text('x_user_id').primaryKey(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/** Operator alerts already sent, so each one goes out once. */
export const xCardAlerts = pgTable('x_card_alerts', {
  key: text('key').primaryKey(),
  sentAt: timestamp('sent_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Baskets built from an X card, for campaign attribution. The basket id matches the
 * proposal returned to the person; trades prepared from it carry feature source
 * 'x_card'. Aggregated in the admin report without account ids.
 */
export const xCardBaskets = pgTable(
  'x_card_baskets',
  {
    id: integer('id').generatedAlwaysAsIdentity().primaryKey(),
    basketId: uuid('basket_id').notNull().unique(),
    cardId: text('card_id').notNull(),
    /** Who built the basket (signed-in session), not necessarily the card's owner. */
    privyUserId: text('privy_user_id').notNull(),
    /** True when the builder made the card while signed in (`x_cards.created_by`). */
    ownCard: boolean('own_card').notNull(),
    amountUsd: numeric('amount_usd', { precision: 20, scale: 2 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('x_card_baskets_created_idx').on(table.createdAt),
    index('x_card_baskets_card_idx').on(table.cardId, table.createdAt),
  ],
);

/**
 * Daily holder counts for Solana stock tokens from CoinGecko's onchain data
 * (beta). A cache of public market data: one row per mint per UTC day.
 */
export const tokenHolderStats = pgTable(
  'token_holder_stats',
  {
    mint: text('mint').notNull(),
    day: date('day', { mode: 'string' }).notNull(),
    source: text('source').$type<'token_info' | 'holders_chart'>().notNull(),
    holderCount: integer('holder_count').notNull(),
    top10Pct: numeric('top10_pct', { precision: 7, scale: 4 }),
    rank11to20Pct: numeric('rank11_20_pct', { precision: 7, scale: 4 }),
    rank21to40Pct: numeric('rank21_40_pct', { precision: 7, scale: 4 }),
    restPct: numeric('rest_pct', { precision: 7, scale: 4 }),
    sourceUpdatedAt: timestamp('source_updated_at', { withTimezone: true }),
    fetchedAt: timestamp('fetched_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.mint, table.day] }),
    index('token_holder_stats_fetched_idx').on(table.fetchedAt),
  ],
);
/** Campaign records track entitlement and reconciliation. Finalized Solana transfers record delivery. */
export const rewardWeeks = pgTable(
  'reward_weeks',
  {
    startsAt: timestamp('starts_at', { withTimezone: true }).primaryKey(),
    mints: text('mints').array().notNull(),
    rulesVersion: integer('rules_version').notNull().default(1),
    settledAt: timestamp('settled_at', { withTimezone: true }),
    paused: boolean('paused').notNull().default(false),
    report: jsonb('report'),
  },
  (t) => [
    check('reward_weeks_report_check', sql`jsonb_typeof(${t.report})='array'`),
    check('reward_weeks_mints_check', sql`cardinality(${t.mints})>0`),
    check('reward_weeks_rules_version_check', sql`${t.rulesVersion}=1`),
  ],
);
export const rewardClearances = pgTable(
  'reward_clearances',
  {
    userId: text('user_id').notNull(),
    mint: text('mint').notNull(),
    country: text('country').notNull(),
    validUntil: timestamp('valid_until', { withTimezone: true }).notNull(),
    evidence: text('evidence').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.mint] })],
);
export const rewardReviews = pgTable(
  'reward_reviews',
  {
    week: timestamp('week', { withTimezone: true })
      .notNull()
      .references(() => rewardWeeks.startsAt),
    userId: text('user_id').notNull(),
    reviewedMint: text('reviewed_mint').notNull(),
    eligible: boolean('eligible').notNull(),
    reason: text('reason').notNull(),
  },
  (t) => [primaryKey({ columns: [t.week, t.userId] })],
);
export const rewardAwards = pgTable(
  'reward_awards',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    week: timestamp('week', { withTimezone: true })
      .notNull()
      .references(() => rewardWeeks.startsAt),
    place: integer('place').notNull(),
    userId: text('user_id').notNull(),
    wallet: text('wallet').notNull(),
    mint: text('mint').notNull(),
    ticker: text('ticker').notNull(),
    deadline: timestamp('deadline', { withTimezone: true }).notNull(),
    /** See `payoutStates` in api/src/rewards/payout-states.ts. */
    status: text('status')
      .$type<RewardPayoutStatus>()
      .notNull()
      .default('unclaimed'),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    lastChecked: timestamp('last_checked', { withTimezone: true }),
    issue: text('issue'),
    alertedIssue: text('alerted_issue'),
    networkFeeLamports: bigint('network_fee_lamports', { mode: 'number' })
      .notNull()
      .default(0),
    rentLamports: bigint('rent_lamports', { mode: 'number' })
      .notNull()
      .default(0),
    rawAmount: numeric('raw_amount', { precision: 20, scale: 0 }),
    decimals: integer('decimals'),
    signedTx: text('signed_tx'),
    signature: text('signature').unique(),
    expiryHeight: bigint('expiry_height', { mode: 'number' }),
    preparedSlot: bigint('prepared_slot', { mode: 'number' }),
    attempts: jsonb('attempts').notNull().default([]),
  },
  (t) => [
    unique().on(t.week, t.userId),
    unique().on(t.week, t.wallet),
    unique().on(t.week, t.place),
    check('reward_awards_place_check', sql`${t.place} between 1 and 10`),
    check(
      'reward_awards_check',
      sql`${t.paidAt} is null or (${t.signature} is not null and ${t.claimedAt} is not null)`,
    ),
    check(
      'reward_awards_status_valid',
      sql`${t.status} in ('unclaimed', 'claimed', 'signed', 'unconfirmed', 'failed', 'paid')`,
    ),
    index('reward_awards_owner_idx').on(t.userId, t.week.desc()),
  ],
);
export * from './strategy-secrets.schema';
export * from './strategy-jobs.schema';
export * from '../strategies/mandates/mandates.schema';
export * from '../strategies/arena/arena.schema';

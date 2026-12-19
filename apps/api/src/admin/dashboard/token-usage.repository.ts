import { Inject, Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import { DRIZZLE } from '../../config/constants';
import type { Database } from '../../database/database.provider';
import { agentRuns, agentThreads } from '../../database/schema';

const PAGE_SIZE = 25;

/** Token and cost totals for a set of finished agent runs. */
export interface UsageTotals {
  runs: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  reasoningTokens: number;
  /** Null when any run in the set had no known cost: unknown is not zero. */
  costUsd: number | null;
}

export interface UsageAccountRow extends UsageTotals {
  /** Privy user id, or null for chats from a wallet that was not signed in. */
  userId: string | null;
  /** The chat wallet, when the account chatted. */
  wallet: string | null;
  chatRuns: number;
  lastRunAt: string;
}

export interface UsageModelRow extends UsageTotals {
  /** Gateway and model as recorded, such as `cencori/gpt-5.5`. */
  model: string;
}

export interface TokenUsageReport {
  totals: UsageTotals & {
    accounts: number;
    /** Runs with no owner and no chat thread, such as smoke tests. */
    unattributedRuns: number;
  };
  models: UsageModelRow[];
  rows: UsageAccountRow[];
  page: number;
  hasNext: boolean;
  note: string;
}

/**
 * Model tokens spent by each account, from the runs of Oren's agent loop
 * (`agent_runs`): chat messages and strategy work. A chat run is tied to its
 * thread's wallet, so chats from wallets without a session still count.
 */
@Injectable()
export class TokenUsageRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async report(
    start: Date,
    end: Date,
    page: number,
  ): Promise<TokenUsageReport> {
    // A chat run's thread id lives in its meta; compare as text so a
    // malformed id matches nothing instead of failing the cast.
    const runs = sql`
      select
        ${agentRuns.ownerId} as user_id,
        ${agentThreads.walletAddress} as wallet,
        coalesce(${agentRuns.ownerId}, 'wallet:' || ${agentThreads.walletAddress}) as account,
        ${agentRuns.kind} as kind,
        ${agentRuns.model} as model,
        ${agentRuns.usage} as usage,
        ${agentRuns.startedAt} as started_at
      from ${agentRuns}
      left join ${agentThreads}
        on ${agentRuns.kind} = 'chat'
        and ${agentThreads.id}::text = ${agentRuns.meta}->>'threadId'
      where ${agentRuns.usage} is not null
        and ${agentRuns.startedAt} >= ${start.toISOString()}::timestamptz
        and ${agentRuns.startedAt} < ${end.toISOString()}::timestamptz`;

    const [[totals], models, accounts] = await Promise.all([
      this.db.execute<TotalsRow>(sql`
        with runs as (${runs})
        select ${totalColumns},
          count(distinct account)::int as accounts,
          (count(*) filter (where account is null))::int as unattributed_runs
        from runs`),
      this.db.execute<TotalsRow & { model: string }>(sql`
        with runs as (${runs})
        select model, ${totalColumns}
        from runs
        group by model
        order by sum(${tokens}) desc, model`),
      this.db.execute<AccountRow>(sql`
        with runs as (${runs})
        select
          max(user_id) as user_id,
          max(wallet) as wallet,
          (count(*) filter (where kind = 'chat'))::int as chat_runs,
          max(started_at) as last_run_at,
          ${totalColumns}
        from runs
        where account is not null
        group by account
        order by sum(${tokens}) desc, account
        limit ${PAGE_SIZE + 1}
        offset ${(page - 1) * PAGE_SIZE}`),
    ]);

    return {
      totals: {
        ...usageTotals(totals),
        accounts: totals.accounts,
        unattributedRuns: totals.unattributed_runs,
      },
      models: models.map((row) => ({ model: row.model, ...usageTotals(row) })),
      rows: accounts.slice(0, PAGE_SIZE).map((row) => ({
        userId: row.user_id,
        wallet: row.wallet,
        chatRuns: row.chat_runs,
        lastRunAt: new Date(row.last_run_at).toISOString(),
        ...usageTotals(row),
      })),
      page,
      hasNext: accounts.length > PAGE_SIZE,
      note: 'Tokens recorded by Oren for chat and strategy runs that finished. Costs are priced from list prices, so they can differ from the provider bill.',
    };
  }
}

interface TotalsRow extends Record<string, unknown> {
  runs: number;
  input_tokens: number;
  output_tokens: number;
  cached_input_tokens: number;
  reasoning_tokens: number;
  cost_usd: number | null;
  accounts: number;
  unattributed_runs: number;
}

interface AccountRow extends TotalsRow {
  user_id: string | null;
  wallet: string | null;
  chat_runs: number;
  last_run_at: string | Date;
}

const field = (name: string): SQL =>
  sql`coalesce((usage->>${name})::bigint, 0)`;

const tokens = sql`${field('inputTokens')} + ${field('outputTokens')}`;

// Sums fit a float8 exactly well past any realistic token count. Cost is
// unknown for the whole group when one run's cost was unknown.
const totalColumns = sql`
  count(*)::int as runs,
  coalesce(sum(${field('inputTokens')}), 0)::float8 as input_tokens,
  coalesce(sum(${field('outputTokens')}), 0)::float8 as output_tokens,
  coalesce(sum(${field('cachedInputTokens')}), 0)::float8 as cached_input_tokens,
  coalesce(sum(${field('reasoningTokens')}), 0)::float8 as reasoning_tokens,
  case
    when bool_or(usage->>'costUsd' is null) then null
    else coalesce(sum((usage->>'costUsd')::numeric), 0)::float8
  end as cost_usd`;

function usageTotals(row: TotalsRow): UsageTotals {
  return {
    runs: row.runs,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    cachedInputTokens: row.cached_input_tokens,
    reasoningTokens: row.reasoning_tokens,
    costUsd: row.cost_usd,
  };
}

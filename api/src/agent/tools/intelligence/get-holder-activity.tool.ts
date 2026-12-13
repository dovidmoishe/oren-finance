import { Injectable } from '@nestjs/common';
import type { DripCaller } from '../../../drip/drip-access';
import { HoldersService } from '../../../holders/holders.service';
import {
  stringSchema,
  tool,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { AgentStockResolver } from '../stock-resolver';
import { StrategyToolAccess } from '../strategy/strategy-tool-access';
import { required } from '../tool-input';

/** What the model must keep in mind when it explains the numbers. */
export const HOLDER_RULES =
  'These are on-chain holders of one Solana token for the stock (for example NVDAx), not owners of company shares. ' +
  'Counts include tiny dust balances, so describe changes, not the level, as interest. ' +
  'The distribution is share of total supply and includes exchanges, liquidity pools and the issuer, so a high top-10 share is usually custody, not a few investors. ' +
  'The data is CoinGecko beta: say so, and mention data_quality when it is not ok. ' +
  'Only describe matched wallet balance changes. Never infer purchases or sales from transfers or rank changes. ' +
  'Never turn holder data alone into a buy or sell call.';

/**
 * Holder count, its 7- and 30-day change and the supply distribution for a
 * stock's Solana token, for any signed-in caller. The reviewed investor read
 * is added for strategy testers only.
 */
@Injectable()
export class GetHolderActivityTool implements AgentTool {
  readonly name = 'getHolderActivity';
  readonly activity = {
    running: 'Checking token holders',
    done: 'Checked token holders',
  };
  readonly paid = true;
  readonly definition = tool(
    this.name,
    `Get how many wallets hold a stock's Solana token, how that count changed over 7 and 30 days, and how supply is split across the largest holders. Deterministic numbers from CoinGecko on-chain data (beta); explain them, never invent or extrapolate them. ${HOLDER_RULES}`,
    { assetIdOrTicker: stringSchema },
  );

  constructor(
    private readonly access: StrategyToolAccess,
    private readonly stocks: AgentStockResolver,
    private readonly holders: HoldersService,
  ) {}

  availableFor(caller: DripCaller): boolean {
    return this.holders.configured && !!caller.userId?.trim();
  }

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const stock = await this.stocks.resolve(required(input, 'assetIdOrTicker'));
    return this.forStock(stock, context);
  }

  async forStock(stock: { id: string; ticker: string }, caller: DripCaller) {
    const activity = await this.holders.activity(
      { id: stock.id, ticker: stock.ticker },
      { investors: this.access.isTester(caller) },
    );
    if (!activity.available) return { output: activity, modelOutput: activity };
    return {
      output: activity,
      modelOutput: {
        ticker: activity.ticker,
        token: activity.symbol ?? activity.mint,
        holder_count: activity.holderCount,
        ...(activity.investors !== undefined && {
          observed_investors: activity.investors,
        }),
        holder_growth_7d_pct: activity.holderGrowth7dPct,
        holder_growth_30d_pct: activity.holderGrowth30dPct,
        supply_share_pct: activity.distribution && {
          top_10: activity.distribution.top10Pct,
          ranks_11_20: activity.distribution.rank11to20Pct,
          ranks_21_40: activity.distribution.rank21to40Pct,
          rest: activity.distribution.restPct,
        },
        as_of_day: activity.asOfDay,
        source_updated_at: activity.sourceUpdatedAt,
        data_quality: activity.dataQuality,
        source: activity.source,
        rules: HOLDER_RULES,
      },
    };
  }
}

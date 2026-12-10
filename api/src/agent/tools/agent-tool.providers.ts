import type { Provider, Type } from '@nestjs/common';
import { AGENT_TOOLS, type AgentTool } from './agent-tool';
import { GetDripOpinionsTool } from './drip/get-drip-opinions.tool';
import { GetDripPicksTool } from './drip/get-drip-picks.tool';
import { AnalyzeStockTool } from './intelligence/analyze-stock.tool';
import { FindOpportunitiesTool } from './intelligence/find-opportunities.tool';
import { GetSignalsTool } from './intelligence/get-signals.tool';
import { GetMarketCalendarTool } from './market/get-market-calendar.tool';
import { GetMarketDayRecapTool } from './market/get-market-day-recap.tool';
import { IsMarketOpenTool } from './market/is-market-open.tool';
import { GetPortfolioActivityTool } from './portfolio/get-portfolio-activity.tool';
import { GetPortfolioTool } from './portfolio/get-portfolio.tool';
import { GetTradingCalendarDayTool } from './portfolio/get-trading-calendar-day.tool';
import { GetTradingCalendarTool } from './portfolio/get-trading-calendar.tool';
import { GetCompanyBriefTool } from './research/get-company-brief.tool';
import { GetStockResearchTool } from './research/get-stock-research.tool';
import { GetTradingSkillTool } from './research/get-trading-skill.tool';
import { GetLeaderboardTool } from './social/get-leaderboard.tool';
import { GetTraderProfileTool } from './social/get-trader-profile.tool';
import { PrepareCopyPortfolioTool } from './social/prepare-copy-portfolio.tool';
import { GetBitgetMarketContextTool } from './stock/get-bitget-market-context.tool';
import { GetStockChartTool } from './stock/get-stock-chart.tool';
import { GetStockNewsTool } from './stock/get-stock-news.tool';
import { GetStockTool } from './stock/get-stock.tool';
import { SearchStocksTool } from './stock/search-stocks.tool';
import { AgentStockResolver } from './stock-resolver';
import { DraftStrategyTool } from './strategy/draft-strategy.tool';
import { GetStrategyRunTool } from './strategy/get-strategy-run.tool';
import { ListMyStrategiesTool } from './strategy/list-my-strategies.tool';
import { ListStrategyAssetsTool } from './strategy/list-strategy-assets.tool';
import { ProposeRunChangeTool } from './strategy/propose-run-change.tool';
import { ReviseStrategyTool } from './strategy/revise-strategy.tool';
import { StrategyToolAccess } from './strategy/strategy-tool-access';
import { CreateBasketTool } from './trade/create-basket.tool';
import { GetLimitOrdersTool } from './trade/get-limit-orders.tool';
import { GetSwapQuoteTool } from './trade/get-swap-quote.tool';
import { PrepareBasketPurchaseTool } from './trade/prepare-basket-purchase.tool';
import { PrepareSwapTool } from './trade/prepare-swap.tool';
import { ProposeLimitOrderTool } from './trade/propose-limit-order.tool';
import { GetVaultsTool } from './vault/get-vaults.tool';
import { PrepareLockTool } from './vault/prepare-lock.tool';
import { PrepareUnlockTool } from './vault/prepare-unlock.tool';

/**
 * Every agent tool, in the order the model sees their schemas. Adding a tool
 * means adding its class here; the registry needs no change.
 */
export const AGENT_TOOL_TYPES: readonly Type<AgentTool>[] = [
  GetTradingSkillTool,
  GetPortfolioTool,
  GetPortfolioActivityTool,
  GetTradingCalendarTool,
  GetTradingCalendarDayTool,
  GetStockTool,
  GetBitgetMarketContextTool,
  GetStockChartTool,
  GetStockNewsTool,
  AnalyzeStockTool,
  SearchStocksTool,
  FindOpportunitiesTool,
  GetSignalsTool,
  GetSwapQuoteTool,
  ProposeLimitOrderTool,
  GetLimitOrdersTool,
  PrepareSwapTool,
  CreateBasketTool,
  PrepareBasketPurchaseTool,
  GetVaultsTool,
  PrepareLockTool,
  PrepareUnlockTool,
  GetLeaderboardTool,
  GetTraderProfileTool,
  PrepareCopyPortfolioTool,
  GetCompanyBriefTool,
  IsMarketOpenTool,
  GetMarketCalendarTool,
  GetMarketDayRecapTool,
  GetStockResearchTool,
  GetDripOpinionsTool,
  GetDripPicksTool,
  DraftStrategyTool,
  ReviseStrategyTool,
  ListMyStrategiesTool,
  ListStrategyAssetsTool,
  GetStrategyRunTool,
  ProposeRunChangeTool,
];

export const agentToolProviders: Provider[] = [
  AgentStockResolver,
  StrategyToolAccess,
  ...AGENT_TOOL_TYPES,
  {
    provide: AGENT_TOOLS,
    inject: [...AGENT_TOOL_TYPES],
    useFactory: (...tools: AgentTool[]): readonly AgentTool[] => tools,
  },
];

import { PaidProviderToolBudget } from '../../common/rate-limit';
import type { AgentTool } from './agent-tool';
import { AgentToolRegistry } from './agent-tool.registry';
import { GetDripOpinionsTool } from './drip/get-drip-opinions.tool';
import { GetDripPicksTool } from './drip/get-drip-picks.tool';
import { AnalyzeStockTool } from './intelligence/analyze-stock.tool';
import { FindOpportunitiesTool } from './intelligence/find-opportunities.tool';
import { GetSignalsTool } from './intelligence/get-signals.tool';
import { GetHolderActivityTool } from './intelligence/get-holder-activity.tool';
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

/** Service fakes for a test registry; each is a partial jest double. */
export interface AgentToolFakes {
  portfolio?: unknown;
  market?: unknown;
  news?: unknown;
  intelligence?: unknown;
  execution?: unknown;
  vault?: unknown;
  social?: unknown;
  calendar?: unknown;
  /** Without these, their tools are left out, as an unknown tool. */
  drip?: unknown;
  research?: unknown;
  companyBrief?: unknown;
  marketCalendar?: unknown;
  marketDayRecap?: unknown;
  paidTools?: PaidProviderToolBudget;
  /** CoinGecko token research for analyzeStock; off when omitted. */
  tokenResearch?: unknown;
  /** Holder data for any signed-in caller; testers also see investors. */
  holders?: unknown;
  /** Strategy tools: the env that turns them on, and their stores. */
  strategies?: {
    env: unknown;
    drafts?: unknown;
    versions?: unknown;
    runs?: unknown;
    watch?: unknown;
    tests?: unknown;
    whatIfs?: unknown;
  };
}

/**
 * Builds the registry from fakes without Nest, in the same schema order as
 * `AGENT_TOOL_TYPES`. Fakes are cast with `as never`: they implement only
 * the methods a test exercises.
 */
export function agentToolRegistryForTest(
  fakes: AgentToolFakes = {},
): AgentToolRegistry {
  const fake = (value: unknown) => (value ?? {}) as never;
  const stocks = new AgentStockResolver(fake(fakes.market));
  const { execution, intelligence, social, vault, portfolio, calendar } = {
    execution: fake(fakes.execution),
    intelligence: fake(fakes.intelligence),
    social: fake(fakes.social),
    vault: fake(fakes.vault),
    portfolio: fake(fakes.portfolio),
    calendar: fake(fakes.calendar),
  };
  const when = (dependency: unknown, build: () => AgentTool[]) =>
    dependency ? build() : [];
  const holderTool = new GetHolderActivityTool(
    new StrategyToolAccess(
      fake(fakes.strategies?.env ?? { STRATEGY_USERS: [] }),
    ),
    stocks,
    fake(fakes.holders ?? { configured: false }),
  );
  const tools: AgentTool[] = [
    new GetTradingSkillTool(),
    new GetPortfolioTool(portfolio),
    new GetPortfolioActivityTool(portfolio),
    new GetTradingCalendarTool(calendar),
    new GetTradingCalendarDayTool(calendar),
    new GetStockTool(stocks),
    new GetStockChartTool(stocks, fake(fakes.market)),
    new GetStockNewsTool(stocks, fake(fakes.news)),
    new AnalyzeStockTool(
      stocks,
      intelligence,
      holderTool,
      fake(fakes.tokenResearch ?? { configured: false }),
    ),
    new SearchStocksTool(fake(fakes.market)),
    new FindOpportunitiesTool(intelligence),
    new GetSignalsTool(stocks, intelligence),
    ...when(fakes.holders, () => [holderTool]),
    new GetSwapQuoteTool(execution),
    new ProposeLimitOrderTool(stocks, intelligence, execution),
    new GetLimitOrdersTool(execution),
    new PrepareSwapTool(execution),
    new CreateBasketTool(execution),
    new PrepareBasketPurchaseTool(execution),
    new GetVaultsTool(vault),
    new PrepareLockTool(vault),
    new PrepareUnlockTool(vault),
    new GetLeaderboardTool(social),
    new GetTraderProfileTool(social),
    new PrepareCopyPortfolioTool(social),
    ...when(fakes.companyBrief, () => [
      new GetCompanyBriefTool(
        stocks,
        fake(fakes.companyBrief),
        fake(fakes.research),
      ),
    ]),
    ...when(fakes.marketCalendar, () => [
      new IsMarketOpenTool(fake(fakes.marketCalendar)),
      new GetMarketCalendarTool(fake(fakes.marketCalendar)),
    ]),
    ...when(fakes.marketDayRecap, () => [
      new GetMarketDayRecapTool(fake(fakes.marketDayRecap)),
    ]),
    ...when(fakes.research, () => [
      new GetStockResearchTool(fake(fakes.research)),
    ]),
    ...when(fakes.drip, () => [
      new GetDripOpinionsTool(fake(fakes.drip)),
      new GetDripPicksTool(fake(fakes.drip)),
    ]),
    ...when(fakes.strategies, () => {
      const s = fakes.strategies!; // checked by when()
      const access = new StrategyToolAccess(fake(s.env));
      return [
        new DraftStrategyTool(access, fake(s.drafts)),
        new ReviseStrategyTool(access, fake(s.drafts)),
        new ListMyStrategiesTool(
          access,
          fake(s.versions),
          fake(s.runs),
          fake(s.drafts),
        ),
        new ListStrategyAssetsTool(access, fake(s.drafts)),
        new GetStrategyRunTool(
          access,
          fake(s.runs),
          fake(s.versions),
          fake(s.watch ?? { open: () => Promise.resolve([]) }),
          fake(s.tests ?? { list: () => Promise.resolve([]) }),
          fake(s.whatIfs ?? { forRun: () => Promise.resolve([]) }),
        ),
        new ProposeRunChangeTool(access, fake(s.runs), fake(s.versions)),
      ];
    }),
  ];
  return new AgentToolRegistry(
    tools,
    fakes.paidTools ?? new PaidProviderToolBudget(),
    fake(fakes.drip ?? { enabledFor: () => false }),
  );
}

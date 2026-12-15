import { executeBuyTool } from './execute-buy.tool';
import { executeTradeTool } from './execute-trade.tool';
import { getMarketCalendarTool } from './get-market-calendar.tool';
import { getPortfolioTool } from './get-portfolio.tool';
import { getStockResearchTool } from './get-stock-research.tool';
import { getStockTool } from './get-stock.tool';
import { isMarketOpenTool } from './is-market-open.tool';
import type { McpTool } from './mcp-tool';
import { prepareBuyTool } from './prepare-buy.tool';
import { prepareTradeTool } from './prepare-trade.tool';
import { reviewTradeTool } from './review-trade.tool';
import { searchStocksTool } from './search-stocks.tool';
import { tradeStatusTool } from './trade-status.tool';

/** Every MCP tool, in the order clients list them. Adding one means adding a file here. */
export const MCP_TOOLS: readonly McpTool[] = [
  getPortfolioTool,
  searchStocksTool,
  getStockTool,
  getStockResearchTool,
  isMarketOpenTool,
  getMarketCalendarTool,
  prepareTradeTool,
  prepareBuyTool,
  reviewTradeTool,
  executeBuyTool,
  executeTradeTool,
  tradeStatusTool,
];

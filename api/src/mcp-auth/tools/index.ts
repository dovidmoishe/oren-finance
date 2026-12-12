import { executeBuyTool } from './execute-buy.tool';
import { executeTradeTool } from './execute-trade.tool';
import { getMarketCalendarTool } from './get-market-calendar.tool';
import { getPortfolioTool } from './get-portfolio.tool';
import { getStockResearchTool } from './get-stock-research.tool';
import { getStockTool } from './get-stock.tool';
import { isMarketOpenTool } from './is-market-open.tool';
import type { McpTool } from './mcp-tool';
import { createAgentTool } from './playbooks/create-agent.tool';
import { createPlaybookTool } from './playbooks/create-playbook.tool';
import { getAgentTool } from './playbooks/get-agent.tool';
import { getPlaybookDraftTool } from './playbooks/get-playbook-draft.tool';
import { getPlaybookTestTool } from './playbooks/get-playbook-test.tool';
import { getPlaybookTool } from './playbooks/get-playbook.tool';
import { listAgentsTool } from './playbooks/list-agents.tool';
import { listPlaybooksTool } from './playbooks/list-playbooks.tool';
import { revisePlaybookTool } from './playbooks/revise-playbook.tool';
import {
  endAgentTool,
  pauseAgentTool,
} from './playbooks/set-agent-status.tool';
import { testPlaybookTool } from './playbooks/test-playbook.tool';
import { updateAgentTool } from './playbooks/update-agent.tool';
import {
  getPaperAccountTool,
  listPaperOrdersTool,
  placePaperOrderTool,
} from './paper/paper-tools';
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
  getPaperAccountTool,
  placePaperOrderTool,
  listPaperOrdersTool,
  listPlaybooksTool,
  getPlaybookTool,
  createPlaybookTool,
  revisePlaybookTool,
  getPlaybookDraftTool,
  testPlaybookTool,
  getPlaybookTestTool,
  listAgentsTool,
  getAgentTool,
  createAgentTool,
  updateAgentTool,
  pauseAgentTool,
  endAgentTool,
];

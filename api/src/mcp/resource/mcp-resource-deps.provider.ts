import type { FactoryProvider } from '@nestjs/common';
import { GrowthRecorder } from '../../admin/reporting/growth-recorder.service';
import { PrivyWalletAuth } from '../../auth/privy-wallet-auth';
import { ApprovalRpc } from '../../execution/approval-rpc.service';
import { ExecutionService } from '../../execution/execution.service';
import { MarketCalendarService } from '../../market/calendar/market-calendar.service';
import { MarketService } from '../../market/market.service';
import type { McpResourceDeps } from '../../mcp-auth/mcp-resource';
import { PortfolioService } from '../../portfolio/portfolio.service';
import { ResearchService } from '../../research/research.service';
import { MCP_OAUTH_RUNTIME, type McpOAuth } from '../mcp-oauth.provider';
import { McpSettings } from '../mcp-settings';
import { DELEGATED_TRADE_GATE, type GrantGate } from '../mcp-trading.providers';
import { McpConnectionRepository } from '../repositories/mcp-connection.repository';
import { McpGrantRepository } from '../repositories/mcp-grant.repository';
import { McpIntentRepository } from '../repositories/mcp-intent.repository';
import type { McpPlaybooks } from '../../mcp-auth/tools/playbooks/playbook-access';
import { MCP_PLAYBOOKS } from './mcp-playbooks.provider';
import type { McpPaperOrders } from '../../mcp-auth/tools/paper/paper-access';
import { MCP_PAPER_ORDERS } from './mcp-paper-orders.provider';

/** What MCP tools run with, or null when MCP OAuth is off. */
export const MCP_RESOURCE_DEPS = Symbol('MCP_RESOURCE_DEPS');
export type McpResourceDepsOrNull = McpResourceDeps | null;

export const mcpResourceDepsProvider: FactoryProvider<McpResourceDepsOrNull> = {
  provide: MCP_RESOURCE_DEPS,
  inject: [
    MCP_OAUTH_RUNTIME,
    DELEGATED_TRADE_GATE,
    McpSettings,
    McpConnectionRepository,
    McpGrantRepository,
    McpIntentRepository,
    PrivyWalletAuth,
    MarketService,
    MarketCalendarService,
    PortfolioService,
    ResearchService,
    ExecutionService,
    ApprovalRpc,
    GrowthRecorder,
    MCP_PLAYBOOKS,
    MCP_PAPER_ORDERS,
  ],
  useFactory: (
    oauth: McpOAuth,
    gate: GrantGate,
    settings: McpSettings,
    connections: McpConnectionRepository,
    grants: McpGrantRepository,
    intents: McpIntentRepository,
    auth: PrivyWalletAuth,
    market: MarketService,
    marketCalendar: MarketCalendarService,
    portfolio: PortfolioService,
    research: ResearchService,
    execution: ExecutionService,
    tradeRpc: ApprovalRpc,
    growth: GrowthRecorder,
    playbooks: McpPlaybooks,
    paperOrders: McpPaperOrders,
  ): McpResourceDepsOrNull =>
    oauth && {
      oauth,
      connections,
      grants,
      intents,
      auth,
      market,
      marketCalendar,
      portfolio,
      research,
      execution,
      tradeRpc,
      gate: gate ?? undefined,
      signerPolicyId: settings.signerPolicyId,
      delegatedSides: {
        buy: settings.buysEnabled,
        sell: settings.sellsEnabled,
      },
      growth,
      playbooks,
      paperOrders,
    },
};

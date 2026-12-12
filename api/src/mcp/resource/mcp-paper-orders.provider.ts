import type { FactoryProvider } from '@nestjs/common';
import { APP_ENV } from '../../config/constants';
import type { AppEnv } from '../../config/env.schema';
import type { McpPaperOrders } from '../../mcp-auth/tools/paper/paper-access';
import { PaperOrdersService } from '../../paper/orders/paper-orders.service';
import { strategiesEnabledFor } from '../../strategies/enabled';

/** The user's paper account for MCP tools, on for the same users as playbooks. */
export const MCP_PAPER_ORDERS = Symbol('MCP_PAPER_ORDERS');

export const mcpPaperOrdersProvider: FactoryProvider<McpPaperOrders> = {
  provide: MCP_PAPER_ORDERS,
  inject: [APP_ENV, PaperOrdersService],
  useFactory: (env: AppEnv, orders: PaperOrdersService): McpPaperOrders => ({
    enabledFor: (userId) => strategiesEnabledFor(env, userId),
    orders,
  }),
};

import type { PaperOrdersService } from '../../../paper/orders/paper-orders.service';
import type { McpResourceDeps, McpToolContext } from '../mcp-tool';

/** Paper orders for MCP clients, on for the same users as playbooks. */
export interface McpPaperOrders {
  enabledFor(userId: string): boolean;
  orders: Pick<PaperOrdersService, 'place' | 'account' | 'orders'>;
}

export const PAPER_NOTE =
  'Paper trading: a virtual account that starts with 10,000 USD and fills at live quotes. No wallet, no real money.';

export const offersPaper =
  (scope: string) =>
  ({ connection }: McpToolContext, deps: McpResourceDeps): boolean =>
    connection.tokenScopes.has(scope) &&
    !!deps.paperOrders?.enabledFor(connection.userId);

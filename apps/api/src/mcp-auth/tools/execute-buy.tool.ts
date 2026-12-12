import { z } from 'zod';
import { defineMcpTool, type McpToolContext } from './mcp-tool';
import { openTradeReview } from './open-trade-review';

/** Legacy name kept for clients connected without the execute scope. */
export const executeBuyTool = defineMcpTool({
  name: 'execute_buy',
  title: 'Open trade review',
  description:
    'Get the Oren browser review link for a prepared buy or sell intent. The user signs there.',
  inputSchema: z.object({ intentId: z.uuid() }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  },
  available: ({ connection }: McpToolContext) =>
    connection.tokenScopes.has('oren.trade.prepare') &&
    !connection.tokenScopes.has('oren.trade.execute'),
  handler: openTradeReview,
});

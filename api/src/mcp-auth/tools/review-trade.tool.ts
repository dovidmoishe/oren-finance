import { z } from 'zod';
import { defineMcpTool, hasScope } from './mcp-tool';
import { openTradeReview } from './open-trade-review';

export const reviewTradeTool = defineMcpTool({
  name: 'review_trade',
  title: 'Open trade review',
  description:
    'Get the Oren browser review link for a prepared buy or sell intent. The user signs there. Works for delegated intents too: the intent moves to browser review and can no longer be executed by execute_trade.',
  inputSchema: z.object({ intentId: z.uuid() }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  },
  available: hasScope('oren.trade.prepare'),
  handler: openTradeReview,
});

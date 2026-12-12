import { z } from 'zod';
import { MAX_MCP_TRADE_USD } from '../grant-spend-limits';
import { defineMcpTool, jsonResult, textError } from './mcp-tool';

/** Legacy browser-only buy, offered when the connection cannot execute. */
export const prepareBuyTool = defineMcpTool({
  name: 'prepare_buy',
  title: 'Prepare buy request',
  description:
    'Save a USDC stock buy request for browser review. This does not sign or submit a trade.',
  inputSchema: z.object({
    assetId: z.string().trim().min(1).max(80),
    amountUsd: z.number().finite().min(0.01).max(MAX_MCP_TRADE_USD),
    slippageBps: z.number().int().min(1).max(50).default(50),
  }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  },
  available: ({ connection }) =>
    connection.tokenScopes.has('oren.trade.prepare') &&
    !connection.tokenScopes.has('oren.trade.execute'),
  handler: async (
    deps,
    { assetId, amountUsd, slippageBps },
    { connection },
  ) => {
    const stock = await deps.market.getStock(assetId);
    if (!stock.variants.some((variant) => variant.tradable))
      return textError('No tradable stock variant is available.');
    const intent = await deps.intents.create({
      grantId: connection.grantId,
      clientId: connection.clientId,
      userId: connection.userId,
      wallet: connection.wallet,
      assetId: stock.id,
      ticker: stock.ticker,
      amountUsd: amountUsd.toFixed(6),
      slippageBps,
      expiresAt: new Date(Date.now() + 10 * 60_000),
    });
    return jsonResult({
      intentId: intent.id,
      ticker: stock.ticker,
      amountUsd,
      slippageBps,
      expiresAt: intent.expiresAt.toISOString(),
    });
  },
});

import { z } from 'zod';
import { defineMcpTool, hasScope, jsonResult } from './mcp-tool';

export const getStockTool = defineMcpTool({
  name: 'get_stock',
  title: 'Get stock',
  description: 'Get canonical stock detail by asset id.',
  inputSchema: z.object({ assetId: z.string().trim().min(1).max(80) }),
  annotations: { readOnlyHint: true, openWorldHint: false },
  available: hasScope('oren.read'),
  handler: async (deps, { assetId }, { connection, requestId }) => {
    const result = await deps.market.getStock(assetId);
    void deps.growth?.recordMcpStockContext?.({
      accountId: connection.userId,
      sourceId: `mcp:${connection.grantId}:get_stock:${requestId}`,
    });
    return jsonResult(result);
  },
});

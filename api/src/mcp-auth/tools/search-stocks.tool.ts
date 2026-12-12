import { z } from 'zod';
import { defineMcpTool, hasScope, jsonResult } from './mcp-tool';

export const searchStocksTool = defineMcpTool({
  name: 'search_stocks',
  title: 'Search stocks',
  description: 'Search tokenized stocks by ticker or company name.',
  inputSchema: z.object({ query: z.string().trim().min(1).max(80) }),
  annotations: { readOnlyHint: true, openWorldHint: false },
  available: hasScope('oren.read'),
  handler: async (deps, { query }) =>
    jsonResult(await deps.market.searchStocks(query)),
});

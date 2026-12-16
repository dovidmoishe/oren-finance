import { z } from 'zod';
import { defineMcpTool, hasScope, jsonResult } from './mcp-tool';

export const getPortfolioTool = defineMcpTool({
  name: 'get_portfolio',
  title: 'Get portfolio',
  description:
    'Read the Oren portfolio for the wallet approved during connection.',
  inputSchema: z.object({}),
  annotations: { readOnlyHint: true, openWorldHint: false },
  available: hasScope('oren.read'),
  handler: async (deps, _input, { connection }) =>
    jsonResult(await deps.portfolio.getPortfolio(connection.wallet)),
});

import { z } from 'zod';
import { defineMcpTool, hasScope, jsonResult, textError } from './mcp-tool';

/** Errors whose message is safe and useful to show the caller as-is. */
const PUBLIC_RESEARCH_ERRORS = new Set([
  'Ambiguous stock',
  'Unsupported stock',
]);

export const getStockResearchTool = defineMcpTool({
  name: 'get_stock_research',
  title: 'Get stock research',
  description:
    'Read the cited research report for one canonical stock, including SEC company facts when the issuer is verified. Portfolio context uses the wallet approved for this connection. Writer-opinion feeds are omitted. This does not prepare or submit a trade.',
  inputSchema: z.object({
    assetId: z.string().trim().min(1).max(80),
  }),
  annotations: { readOnlyHint: true, openWorldHint: false },
  available: hasScope('oren.read'),
  handler: async (deps, { assetId }, { connection, requestId }) => {
    if (!/^[A-Za-z0-9._:-]{1,80}$/.test(assetId))
      return textError('Invalid asset id.');
    if (!deps.research) return textError('Company research is unavailable.');
    try {
      const result = await deps.research.getStock(
        assetId,
        { userId: connection.userId, walletAddress: connection.wallet },
        { audience: 'mcp' },
      );
      void deps.growth?.recordResearch?.({
        accountId: connection.userId,
        sourceId: `mcp:${connection.grantId}:get_stock_research:${requestId}`,
        lane: 'mcp',
        tool: 'get_stock_research',
      });
      return jsonResult(result);
    } catch (error) {
      // Documented fallback: the tool reports a sanitized message instead of
      // failing the MCP call; provider details never reach the client.
      return textError(
        error instanceof Error && PUBLIC_RESEARCH_ERRORS.has(error.message)
          ? error.message
          : 'Company research is unavailable.',
      );
    }
  },
});

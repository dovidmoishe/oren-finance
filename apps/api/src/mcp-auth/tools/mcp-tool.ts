import type {
  CallToolResult,
  McpServer,
  StandardSchemaWithJSON,
  ToolAnnotations,
} from '@modelcontextprotocol/server';
import type { z } from 'zod';
import type { PrivyWalletAuth } from '../../auth/privy-wallet-auth';
import type { ApprovalRpc } from '../../execution/approval-rpc.service';
import type { ExecutionService } from '../../execution/execution.service';
import type { MarketCalendarService } from '../../market/calendar/market-calendar.service';
import type { MarketService } from '../../market/market.service';
import type { McpConnectionRepository } from '../../mcp/repositories/mcp-connection.repository';
import type { McpGrantRepository } from '../../mcp/repositories/mcp-grant.repository';
import type { McpIntentRepository } from '../../mcp/repositories/mcp-intent.repository';
import type { PortfolioService } from '../../portfolio/portfolio.service';
import type { McpOAuthRuntime } from '../oauth-runtime';
import type { SignerGateClient } from '../signer-gate.client';

/** Everything the MCP resource and its tools use, provided by Nest DI. */
export interface McpResourceDeps {
  connections: Pick<McpConnectionRepository, 'findForToken'>;
  grants: Pick<McpGrantRepository, 'latestDelegation'>;
  intents: McpIntentRepository;
  auth: Pick<PrivyWalletAuth, 'verifyMcpWallet'>;
  market: MarketService;
  portfolio: PortfolioService;
  execution: ExecutionService;
  tradeRpc: Pick<ApprovalRpc, 'status'>;
  /** Absent only in tests; the tool then answers that research is unavailable. */
  research?: {
    getStock(
      assetId: string,
      caller: { userId: string; walletAddress: string; email?: string },
      options?: { audience?: 'app' | 'mcp' },
    ): Promise<unknown>;
  };
  /** US cash-session hours and official macro releases. Read-only. */
  marketCalendar?: Pick<
    MarketCalendarService,
    'isMarketOpen' | 'getMarketCalendar'
  >;
  oauth: McpOAuthRuntime;
  /** Set only when delegated trades are enabled and the gate is configured. */
  gate?: SignerGateClient;
  signerPolicyId?: string;
  delegatedSides?: { buy: boolean; sell: boolean };
  growth?: {
    recordOauth(input: {
      eventType: 'oauth_expired';
      accountId?: string;
      sourceId: string;
    }): Promise<void>;
    recordResearch?(input: {
      accountId: string;
      sourceId: string;
      lane: 'mcp';
      tool: 'get_stock_research';
    }): Promise<void>;
    recordMcpStockContext?(input: {
      accountId: string;
      sourceId: string;
    }): Promise<void>;
  };
}

/** The verified connection a tool call runs as. Tools never take a wallet as input. */
export interface McpConnection {
  grantId: string;
  clientId: string;
  userId: string;
  walletId: string;
  wallet: string;
  scopes: string;
  createdAt: Date;
  tokenScopes: ReadonlySet<string>;
}

export interface McpToolContext {
  connection: McpConnection;
  /** One id per MCP HTTP request, for growth event dedupe. */
  requestId: string;
}

export interface McpToolDefinition<Input extends z.ZodObject> {
  name: string;
  title: string;
  description: string;
  inputSchema: Input;
  annotations?: ToolAnnotations;
  /** Whether this connection's scopes (and the deployment) offer the tool. */
  available(context: McpToolContext, deps: McpResourceDeps): boolean;
  handler(
    deps: McpResourceDeps,
    input: z.infer<Input>,
    context: McpToolContext,
  ): Promise<CallToolResult>;
}

/** A tool with its input type erased, so different tools share one list. */
export interface McpTool {
  name: string;
  available(context: McpToolContext, deps: McpResourceDeps): boolean;
  register(
    server: McpServer,
    deps: McpResourceDeps,
    context: McpToolContext,
  ): void;
  /**
   * Runs the tool outside an MCP server (Telegram's chat), with the same
   * input schema and handler. The caller checks `available` first.
   */
  call(
    deps: McpResourceDeps,
    input: unknown,
    context: McpToolContext,
  ): Promise<CallToolResult>;
}

export function defineMcpTool<Input extends z.ZodObject>(
  tool: McpToolDefinition<Input>,
): McpTool {
  return {
    name: tool.name,
    available: (context, deps) => tool.available(context, deps),
    register(server, deps, context) {
      const inputSchema: StandardSchemaWithJSON = tool.inputSchema;
      server.registerTool(
        tool.name,
        {
          title: tool.title,
          description: tool.description,
          inputSchema,
          ...(tool.annotations ? { annotations: tool.annotations } : {}),
        },
        // The SDK parses the arguments with `inputSchema` before calling us,
        // so `input` is that schema's output; the generic is erased here only.
        (input: unknown) =>
          tool.handler(deps, input as z.infer<Input>, context),
      );
    },
    async call(deps, input, context) {
      const parsed = await tool.inputSchema.safeParseAsync(input);
      if (!parsed.success)
        return textError(
          parsed.error.issues
            .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
            .join('; '),
        );
      return tool.handler(deps, parsed.data, context);
    },
  };
}

export const hasScope =
  (scope: string) =>
  ({ connection }: McpToolContext): boolean =>
    connection.tokenScopes.has(scope);

/** A JSON payload as the single text block every Oren tool returns. */
export function jsonResult(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value) }] };
}

export function textError(text: string): CallToolResult {
  return { content: [{ type: 'text', text }], isError: true };
}

export function jsonError(value: unknown): CallToolResult {
  return { ...jsonResult(value), isError: true };
}

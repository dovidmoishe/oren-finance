import { randomUUID } from 'node:crypto';
import type { CallToolResult } from '@modelcontextprotocol/server';
import {
  nullableNumberSchema,
  stringSchema,
  tool,
  type AgentTool,
  type ToolActivityText,
  type ToolDefinition,
  type ToolInput,
} from '../agent/tools/agent-tool';
import { MCP_TOOLS } from '../mcp-auth/tools';
import { MAX_TRADE_SLIPPAGE_BPS } from '../mcp-auth/tools/prepare-trade.tool';
import type {
  McpConnection,
  McpResourceDeps,
  McpTool,
  McpToolContext,
} from '../mcp-auth/tools/mcp-tool';
import type { McpDelegationRow } from '../mcp/repositories/mcp-grant.repository';

/** Shown to the model when it tries to place a trade it prepared in the same reply. */
export const CONFIRM_FIRST =
  'Not placed. Show the user the trade first and wait for them to confirm it in a new message. Then call executeTrade with this intentId.';

/** What an MCP tool returned, as the agent tool output. */
export function mcpToolOutput(result: CallToolResult): unknown {
  const block = result.content.find((item) => item.type === 'text');
  const text = block?.type === 'text' ? block.text : '';
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    // Documented fallback: MCP tools answer some errors in plain text.
    body = { message: text };
  }
  if (!result.isError) return body;
  return typeof body === 'object' && body !== null
    ? { error: true, ...body }
    : { error: true, message: text };
}

/** Drops the nulls strict tool schemas make the model send for unused fields. */
function withoutNulls(input: ToolInput): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== null),
  );
}

/**
 * The slippage a chat trade is prepared with: the most MCP allows, capped by
 * the active signing grant's limit so the trade can still be signed in chat.
 * Undefined leaves MCP's default. The model never chooses it.
 */
function chatSlippageBps(
  delegation: Pick<McpDelegationRow, 'status' | 'maxSlippageBps'> | undefined,
): number | undefined {
  if (delegation?.status !== 'active') return undefined;
  if (delegation.maxSlippageBps >= MAX_TRADE_SLIPPAGE_BPS) return undefined;
  // MCP needs at least 1 bp; a lower grant falls back to approval in Oren.
  return Math.max(1, delegation.maxSlippageBps);
}

interface TradeToolSpec {
  mcpName: string;
  definition: ToolDefinition;
  activity: ToolActivityText;
  /** The MCP input built from the model's arguments; a string refuses the call with that text. */
  input(
    args: Record<string, unknown>,
  ):
    | Promise<Record<string, unknown> | string>
    | Record<string, unknown>
    | string;
  /** Runs after a successful call, with its output. */
  after?(output: unknown): void;
}

const intentIdSchema = {
  intentId: {
    ...stringSchema,
    description: 'The intentId prepareTrade returned.',
  },
};

/**
 * The MCP server's trade tools for one Telegram reply, run under the chat's
 * own connection: same quotes, intents, signing grant checks and limits.
 * Only tools the connection's scopes allow are offered: without in-chat
 * signing, prepareTrade answers with a link to approve the trade in Oren.
 * A trade prepared in this reply cannot be placed in it, so the user always
 * sees the terms and confirms them in a later message.
 */
export function telegramTradeTools(
  deps: McpResourceDeps,
  connection: McpConnection,
  mcpTools: readonly McpTool[] = MCP_TOOLS,
): AgentTool[] {
  const preparedNow = new Set<string>();
  const context: McpToolContext = { connection, requestId: randomUUID() };
  const specs: TradeToolSpec[] = [
    {
      mcpName: 'prepare_trade',
      definition: tool(
        'prepareTrade',
        'Prepare a stock buy (amountUsd in USDC) or sell (amountShares). Use the assetId from getStock or searchStocks. Returns an intentId. mode "delegated": show the ticker, amount and minimum received and ask the user to confirm; call executeTrade only after they confirm in a new message. Otherwise share approvalUrl as a bare link: the user approves this one trade in Oren. Relay message when present.',
        {
          assetId: stringSchema,
          side: { type: 'string', enum: ['buy', 'sell'] },
          amountUsd: nullableNumberSchema,
          amountShares: nullableNumberSchema,
        },
      ),
      activity: { running: 'Preparing the trade', done: 'Prepared the trade' },
      input: async ({ assetId, side, amountUsd, amountShares }) => {
        // Only a connection that can sign in chat needs the grant's limit.
        const slippageBps = connection.tokenScopes.has('oren.trade.execute')
          ? chatSlippageBps(await deps.grants.latestDelegation(connection))
          : undefined;
        return Object.fromEntries(
          Object.entries({
            assetId,
            side,
            amountUsd,
            amountShares,
            slippageBps,
          }).filter(([, value]) => value !== undefined),
        );
      },
      after: (output) => {
        const intentId = (output as { intentId?: unknown } | null)?.intentId;
        if (typeof intentId === 'string') preparedNow.add(intentId);
      },
    },
    {
      mcpName: 'execute_trade',
      definition: tool(
        'executeTrade',
        'Place a trade prepareTrade returned in mode "delegated", after the user confirmed it in a new message. Signed in chat under the user’s signing grant and its limits. status "confirmed" means it filled; "broadcast" or "pending" means it was sent and Solana has not confirmed it yet, so check with getTradeStatus before saying it filled.',
        intentIdSchema,
      ),
      activity: { running: 'Placing the trade', done: 'Sent the trade' },
      input: ({ intentId }) =>
        typeof intentId === 'string' && preparedNow.has(intentId)
          ? CONFIRM_FIRST
          : {
              intentId,
              // One key per intent: a repeated call never places it twice.
              idempotencyKey: `telegram_${String(intentId)}`,
            },
    },
    {
      mcpName: 'trade_status',
      definition: tool(
        'getTradeStatus',
        'Check a trade by intentId: whether it filled on Solana, is still pending, failed, or still waits for approval in Oren.',
        intentIdSchema,
      ),
      activity: { running: 'Checking the trade', done: 'Checked the trade' },
      input: (args) => args,
    },
  ];
  return specs.flatMap((spec) => {
    const mcpTool = mcpTools.find((item) => item.name === spec.mcpName);
    if (!mcpTool?.available(context, deps)) return [];
    const agentTool: AgentTool = {
      name: spec.definition.name,
      definition: spec.definition,
      activity: spec.activity,
      async execute(input) {
        const request = await spec.input(withoutNulls(input));
        if (typeof request === 'string')
          return { output: { error: true, message: request } };
        const output = mcpToolOutput(
          await mcpTool.call(deps, request, context),
        );
        spec.after?.(output);
        return { output };
      },
    };
    return [agentTool];
  });
}

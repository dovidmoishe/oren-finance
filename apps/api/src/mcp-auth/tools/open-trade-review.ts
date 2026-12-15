import type { CallToolResult } from '@modelcontextprotocol/server';
import {
  jsonResult,
  textError,
  type McpResourceDeps,
  type McpToolContext,
} from './mcp-tool';
import { browserApprovalRequired } from './trade-messages';

/** Shared by review_trade and its legacy alias execute_buy. */
export async function openTradeReview(
  deps: McpResourceDeps,
  { intentId }: { intentId: string },
  { connection }: McpToolContext,
): Promise<CallToolResult> {
  const unavailable = textError('Intent expired or unavailable.');
  const intent = await deps.intents.findPreparedForConnection(
    intentId,
    connection,
  );
  if (!intent) return unavailable;
  if (intent.mode === 'delegated') {
    // Some clients (Claude.ai) will not execute trades. Hand a still-prepared
    // delegated intent to browser review, as the gate-rejection path does;
    // once converted the delegated path can no longer execute it.
    const converted = await deps.intents.moveToBrowserReview(intentId, {
      onlyUnexpired: true,
    });
    if (!converted) return unavailable;
  } else if (intent.mode !== 'browser') return unavailable;
  return jsonResult(browserApprovalRequired(deps, intentId));
}

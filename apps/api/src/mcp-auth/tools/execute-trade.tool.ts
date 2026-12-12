import type { CallToolResult } from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  SOL_FEE_MESSAGE,
  SOL_RENT_MESSAGE,
} from '../../execution/simulation-failure';
import { delegatedFailureBody } from '../../execution/simulation-reason';
import type { McpIntentRow } from '../../mcp/repositories/mcp-intent.repository';
import {
  SignerGateRejection,
  publicGateFailureCode,
} from '../signer-gate.errors';
import { signingOutcome } from '../signing-outcome';
import {
  defineMcpTool,
  jsonError,
  jsonResult,
  textError,
  type McpResourceDeps,
} from './mcp-tool';
import {
  browserApprovalRequired,
  delegatedConfirmationMessage,
} from './trade-messages';

/** Gate rejections after which the intent may still be reviewed in the browser. */
const BROWSER_FALLBACK_CODES = [
  'over_budget',
  'inactive_delegation',
  'unsupported_route',
];

/** Turns a signer gate failure into the tool's documented result. */
async function gateFailure(
  deps: McpResourceDeps,
  intentId: string,
  intent: Pick<McpIntentRow, 'status' | 'expiresAt' | 'slippageBps'>,
  error: unknown,
): Promise<CallToolResult> {
  if (error instanceof SignerGateRejection) {
    if (
      error.code === 'insufficient_sol_for_rent' ||
      error.code === 'insufficient_sol_for_fees'
    )
      return jsonError({
        intentId,
        status: 'funding_required',
        reason: error.code,
        message:
          error.code === 'insufficient_sol_for_rent'
            ? SOL_RENT_MESSAGE
            : SOL_FEE_MESSAGE,
        fundingAsset: 'SOL',
        broadcast: false,
      });
    if (error.code === 'reviewed_terms_changed')
      return jsonError({
        intentId,
        status: 'quote_changed',
        reason: 'reviewed_terms_changed',
        signingGrant: 'active',
        message:
          'The fresh quote no longer meets the price that was approved. The signing grant is still active. Prepare a new quote to continue. No transaction was broadcast.',
      });
    const failure = delegatedFailureBody(
      intentId,
      error.code,
      intent.slippageBps,
    );
    if (failure) return jsonError(failure);
    if (
      BROWSER_FALLBACK_CODES.includes(error.code) &&
      intent.status === 'prepared' &&
      intent.expiresAt > new Date() &&
      (await deps.intents.moveToBrowserReview(intentId, {
        onlyUnexpired: false,
      }))
    )
      return jsonResult(browserApprovalRequired(deps, intentId));
  }
  return jsonError({
    intentId,
    status: 'pending_or_unavailable',
    reason: publicGateFailureCode(error),
  });
}

export const executeTradeTool = defineMcpTool({
  name: 'execute_trade',
  title: 'Execute a prepared stock trade',
  description:
    'Execute an intent returned in delegated mode by prepare_trade under the active signing grant. slippage_exceeded means the price moved past the original slippage after one automatic re-quote; the grant is still active. Say that and do not send a browser review link. inactive_delegation is the only result that means signing permission is missing.',
  inputSchema: z.object({
    intentId: z.uuid(),
    idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  }),
  // Signs and broadcasts a real trade on Solana.
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    openWorldHint: true,
  },
  available: ({ connection }, deps) =>
    connection.tokenScopes.has('oren.trade.prepare') &&
    Boolean(deps.gate) &&
    connection.tokenScopes.has('oren.trade.execute'),
  handler: async (deps, { intentId, idempotencyKey }, { connection }) => {
    const intent = await deps.intents.findForConnection(intentId, connection);
    if (!intent) return textError('Intent unavailable.');
    if (
      intent.mode === 'browser' &&
      intent.status === 'prepared' &&
      intent.expiresAt > new Date()
    )
      return jsonResult(browserApprovalRequired(deps, intentId));
    const gate = deps.gate;
    if (intent.mode !== 'delegated' || !gate)
      return textError('Intent unavailable.');
    try {
      const result = await gate.execute(intentId, idempotencyKey, connection);
      return jsonResult({
        intentId,
        status: result.state,
        signature: result.chainSignature,
        ...signingOutcome(result.reason, result.chainSignature),
        ...delegatedConfirmationMessage(result.state, result.chainSignature),
      });
    } catch (error) {
      // Documented fallback: every gate failure becomes a typed tool result.
      return gateFailure(deps, intentId, intent, error);
    }
  },
});

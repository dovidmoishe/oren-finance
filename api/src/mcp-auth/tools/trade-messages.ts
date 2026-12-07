import { delegatedFailureBody } from '../../execution/simulation-reason';
import type { McpResourceDeps } from './mcp-tool';

export function approvalUrl(deps: McpResourceDeps, intentId: string): string {
  return `${deps.oauth.appOrigin}/app/trades/review/${intentId}`;
}

/** The reply that sends the user to browser review for this intent. */
export function browserApprovalRequired(
  deps: McpResourceDeps,
  intentId: string,
) {
  return {
    intentId,
    status: 'browser_approval_required',
    approvalUrl: approvalUrl(deps, intentId),
  };
}

export function delegatedConfirmationMessage(
  status: string,
  signature?: string,
) {
  if (!signature) return {};
  if (status === 'confirmed')
    return {
      confirmationStatus: 'confirmed',
      message: 'Solana confirmed the trade. Quoted amounts are estimates.',
    };
  if (status === 'broadcast' || status === 'pending' || status === 'signed')
    return {
      message:
        status === 'broadcast'
          ? 'The transaction was submitted to Solana. Use trade_status to check confirmation before reporting a fill.'
          : 'The transaction has a signature, but submission or confirmation is pending. Use trade_status before retrying or reporting a fill.',
    };
  return {};
}

export function statusFailure(code: string | null, slippageBps: number) {
  if (!code) return {};
  const body = delegatedFailureBody('status', code, slippageBps);
  if (!body) return {};
  return {
    reason: body.reason,
    message: body.message,
    signingGrant: body.signingGrant,
    broadcast: body.broadcast,
  };
}

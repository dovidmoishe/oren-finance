import { Logger } from '@nestjs/common';
import { z } from 'zod';
import { isSponsoredRequest } from '../../execution/gas-sponsorship';
import { signingOutcome } from '../signing-outcome';
import {
  defineMcpTool,
  hasScope,
  jsonResult,
  textError,
  type McpResourceDeps,
} from './mcp-tool';
import { delegatedConfirmationMessage, statusFailure } from './trade-messages';

const logger = new Logger('McpTradeStatus');

type Execution = NonNullable<
  Awaited<ReturnType<McpResourceDeps['intents']['findDelegatedExecution']>>
>;

function logLookupFailure(lookup: string, executionId: string) {
  return (error: unknown) => {
    // Documented fallback: an unknown chain or gate state is reported as
    // "could not be checked", never as a fill or a failure.
    logger.warn({
      msg: 'Trade status lookup failed',
      lookup,
      executionId,
      error: error instanceof Error ? error.name : 'Error',
    });
    return undefined;
  };
}

/** Status of a delegated execution, reconciled with the gate or the chain. */
async function delegatedStatus(
  deps: McpResourceDeps,
  execution: Execution,
  slippageBps: number,
) {
  const sponsored = isSponsoredRequest(execution.privyRequest ?? {});
  const reconciled =
    sponsored &&
    deps.gate &&
    ['signing', 'pending', 'broadcast'].includes(execution.state)
      ? await deps.gate
          .reconcile(execution.id)
          .catch(logLookupFailure('gate', execution.id))
      : undefined;
  const signature =
    reconciled?.chainSignature ?? execution.chainSignature ?? undefined;
  const chain =
    !sponsored &&
    signature &&
    ['signed', 'pending', 'broadcast'].includes(execution.state)
      ? await deps.tradeRpc
          .status(signature, AbortSignal.timeout(4_000))
          .catch(logLookupFailure('chain', execution.id))
      : undefined;
  const confirmation = chain?.confirmationStatus;
  const settled =
    chain?.err !== undefined &&
    (confirmation === 'confirmed' || confirmation === 'finalized');
  const status = settled
    ? chain?.err
      ? 'failed'
      : 'confirmed'
    : (reconciled?.state ?? execution.state);
  const details = {
    ...signingOutcome(execution.errorCode, signature),
    ...statusFailure(execution.errorCode, slippageBps),
    ...delegatedConfirmationMessage(status, signature),
    ...(settled ? { confirmationStatus: confirmation } : {}),
    ...(signature && status === 'broadcast' && chain === undefined
      ? {
          message:
            'The transaction was submitted, but Solana confirmation could not be checked. Try trade_status again before reporting a fill.',
        }
      : {}),
    ...(settled && chain?.err
      ? {
          reason: 'chain_failure',
          message:
            'Solana recorded a failed transaction. The trade did not fill. A network fee may have been charged.',
        }
      : {}),
  };
  return { status, signature, details };
}

export const tradeStatusTool = defineMcpTool({
  name: 'trade_status',
  title: 'Get trade request status',
  description:
    'Check an Oren trade by intent ID. Use this tool to verify whether a delegated trade settled on Solana. A broadcast or pending response is not a fill.',
  inputSchema: z.object({ intentId: z.uuid() }),
  annotations: { readOnlyHint: true, openWorldHint: false },
  available: hasScope('oren.trade.prepare'),
  handler: async (deps, { intentId }, { connection }) => {
    const intent = await deps.intents.findStatusForConnection(
      intentId,
      connection,
    );
    if (!intent) return textError('Intent unavailable.');
    let status: string =
      intent.status === 'prepared' && intent.expiresAt <= new Date()
        ? 'expired'
        : intent.mode === 'delegated' || intent.status !== 'prepared'
          ? intent.status
          : 'browser_approval_required';
    let signature: string | undefined;
    let signingDetails = {};
    if (intent.mode === 'delegated') {
      const execution = await deps.intents.findDelegatedExecution(intentId);
      if (execution) {
        const delegated = await delegatedStatus(
          deps,
          execution,
          intent.slippageBps,
        );
        status = delegated.status;
        signature = delegated.signature;
        signingDetails = delegated.details;
      }
    }
    if (intent.approvalId) {
      const approval = await deps.intents.findApprovalStatus(
        intent.approvalId,
        connection,
      );
      if (approval) {
        status =
          approval.status === 'prepared' && approval.expiresAt <= new Date()
            ? 'expired'
            : approval.status;
        signature = approval.signature ?? undefined;
      }
    }
    return jsonResult({
      intentId,
      status,
      signature,
      ...signingDetails,
      observedAt: new Date().toISOString(),
    });
  },
});

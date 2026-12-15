import {
  formatRequestForAuthorizationSignature,
  type WalletApiRequestSignatureInput,
} from '@privy-io/node';
import { signingOutcome } from '../mcp-auth/signing-outcome';
import type { Execution } from './signer-gate.repository';

/** The exact bytes both quorum keys sign for this execution's Privy request. */
export function canonicalRequest(execution: Execution) {
  return Buffer.from(
    formatRequestForAuthorizationSignature(
      // Written by this gate from PrivyWalletAuth.signingRequest; jsonb loses the type.
      execution.privyRequest as unknown as WalletApiRequestSignatureInput,
    ),
  );
}

/** What the API sees for an execution. Never includes signed bytes. */
export function executionResponse(execution: Execution, now = new Date()) {
  return {
    executionId: execution.id,
    state: execution.state,
    ...(execution.state === 'challenged' && execution.requestExpiresAt > now
      ? {
          canonicalRequestBase64:
            canonicalRequest(execution).toString('base64'),
        }
      : {}),
    chainSignature: execution.chainSignature ?? undefined,
    ...signingOutcome(execution.errorCode, execution.chainSignature),
    ...(execution.errorCode === 'slippage_requote'
      ? { slippageRequoted: true }
      : {}),
  };
}

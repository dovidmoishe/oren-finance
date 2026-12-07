import { Logger } from '@nestjs/common';
import { validateSponsoredTransaction } from '../execution/gas-sponsorship';
import {
  signingFailureDetails,
  signingOutcome,
} from '../mcp-auth/signing-outcome';
import type { GateReconciler } from './gate-reconciler';
import type {
  Delegation,
  Execution,
  SignerGateRepository,
} from './signer-gate.repository';
import type { SignerGateDependencies } from './signer-gate.types';

const logger = new Logger('SignerGateSubmission');

/**
 * The one Privy call for a claimed execution, and what it leaves behind:
 * a sponsored send, or signed bytes persisted before any broadcast.
 */
export class GateSubmission {
  constructor(
    private readonly deps: Pick<
      SignerGateDependencies,
      'auth' | 'privy' | 'rpc'
    >,
    private readonly repository: SignerGateRepository,
    private readonly reconciler: GateReconciler,
  ) {}

  async sendSponsored(
    execution: Execution,
    delegation: Delegation,
    signatures: string[],
  ) {
    const executionId = execution.id;
    let chainSignature: string | undefined;
    try {
      const result = await this.deps.auth.sendSponsoredTransaction(
        delegation.walletId,
        signatures,
        execution.unsignedTransaction,
        execution.id,
        execution.requestExpiresAt,
      );
      chainSignature = result.signature;
      if (result.signedTransaction)
        validateSponsoredTransaction(
          execution.unsignedTransaction,
          result.signedTransaction,
          delegation.wallet,
          chainSignature,
        );
      await this.repository.markBroadcast(
        executionId,
        execution.intentId,
        ['signing'],
        chainSignature,
        result.signedTransaction,
      );
      return { executionId, state: 'broadcast' as const, chainSignature };
    } catch (error) {
      // No fallback to sign-only or another request/key after a possible broadcast.
      const failure = signingFailureDetails(error);
      const rejected =
        !chainSignature &&
        /^privy_rejected_(400|401|403|404|422)$/.test(failure.errorCode);
      const errorCode = rejected ? 'sponsor_rejected' : 'sponsor_uncertain';
      logger.warn({ msg: 'Sponsored send failed', executionId, ...failure });
      if (rejected)
        await this.repository.failUnsent(executionId, ['signing'], errorCode);
      else
        await this.repository.markPending(
          executionId,
          ['signing', 'broadcast'],
          errorCode,
          chainSignature,
        );
      return {
        executionId,
        state: rejected ? ('failed' as const) : ('pending' as const),
        ...(chainSignature ? { chainSignature } : {}),
        ...signingOutcome(errorCode, chainSignature),
      };
    }
  }

  async signThenBroadcast(
    execution: Execution,
    delegation: Delegation,
    signatures: string[],
  ) {
    const executionId = execution.id;
    let signed: string;
    try {
      const result = await this.deps.privy
        .wallets()
        .solana()
        .signTransaction(delegation.walletId, {
          transaction: execution.unsignedTransaction,
          authorization_context: { signatures },
          idempotency_key: execution.id,
          request_expiry: execution.requestExpiresAt.getTime(),
        });
      signed = result.signed_transaction;
    } catch (error) {
      const failure = signingFailureDetails(error);
      logger.error({
        msg: 'Privy delegated signing failed',
        executionId,
        ...failure,
      });
      await this.repository.markPending(
        executionId,
        ['signing'],
        failure.errorCode,
      );
      return {
        executionId,
        state: 'pending' as const,
        ...signingOutcome(failure.errorCode),
      };
    }
    let chainSignature: string;
    try {
      chainSignature = this.deps.rpc.validateSigned(
        execution.unsignedTransaction,
        signed,
        delegation.wallet,
      );
    } catch (error) {
      // Privy returned bytes for another message. Never persist or send them.
      logger.error({
        msg: 'Privy returned signed bytes that do not match the challenge',
        executionId,
        error: error instanceof Error ? error.name : 'Error',
      });
      await this.repository.markPending(
        executionId,
        ['signing'],
        'signing_rejected',
      );
      return {
        executionId,
        state: 'pending' as const,
        ...signingOutcome('signing_rejected'),
      };
    }
    if (
      !(await this.repository.markSigned(executionId, signed, chainSignature))
    )
      throw new Error('Signed execution changed before persisting bytes');
    return this.reconciler.broadcast(executionId);
  }
}

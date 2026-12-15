import { Logger } from '@nestjs/common';
import type { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import type { ApprovalRpc } from '../execution/approval-rpc.service';
import { isSponsoredRequest } from '../execution/gas-sponsorship';
import { executionResponse } from './gate-response';
import type { Execution, SignerGateRepository } from './signer-gate.repository';

const logger = new Logger('SignerGateReconciler');

/** How long a claimed `signing` row may sit before reconcile may release it. */
export const SIGNING_GRACE_MS = 60_000;

const PRIVY_NOT_SIGNED = /^privy_rejected_(400|401|403|404|409|422)$/;

/**
 * Pure: an unsponsored execution with no persisted bytes whose request has
 * expired. Privy cannot sign it any more and Oren never broadcast it, so once
 * its blockhash has also expired it can never land.
 */
export function unsentAndExpired(execution: Execution, now = Date.now()) {
  if (
    isSponsoredRequest(execution.privyRequest) ||
    execution.chainSignature ||
    execution.signedTransaction ||
    execution.requestExpiresAt.getTime() > now ||
    !Number.isSafeInteger(execution.lastValidBlockHeight) ||
    (execution.lastValidBlockHeight ?? 0) <= 0
  )
    return false;
  if (execution.state === 'signing')
    // A live complete() may still be waiting on Privy; give it time to finish.
    return execution.updatedAt.getTime() + SIGNING_GRACE_MS <= now;
  return (
    execution.state === 'pending' &&
    (execution.errorCode === 'privy_uncertain' ||
      execution.errorCode === 'signing_uncertain' ||
      execution.errorCode === 'signing_rejected' ||
      PRIVY_NOT_SIGNED.test(execution.errorCode ?? ''))
  );
}

/** Moves every waiting execution on: rebroadcast, settle, or release. */
export class GateReconciler {
  constructor(
    private readonly repository: SignerGateRepository,
    private readonly rpc: ApprovalRpc,
    private readonly auth: PrivyWalletAuth,
  ) {}

  /** Send persisted signed bytes. Only from a state that has not landed. */
  async broadcast(executionId: string) {
    const execution = await this.repository.findExecution(executionId);
    if (!execution?.signedTransaction || !execution.chainSignature)
      throw new Error('Signed bytes have not been persisted');
    const pending = {
      executionId,
      state: 'pending' as const,
      chainSignature: execution.chainSignature,
    };
    if (await this.repository.signingHalted()) {
      logger.warn({ msg: 'Broadcast held: signing is halted', executionId });
      return pending;
    }
    try {
      await this.rpc.broadcast(execution.signedTransaction);
    } catch (error) {
      logger.warn({
        msg: 'Delegated broadcast uncertain',
        executionId,
        error: error instanceof Error ? error.name : 'Error',
      });
      await this.repository.markPending(
        executionId,
        ['signed', 'pending', 'broadcast'],
        'broadcast_uncertain',
      );
      return pending;
    }
    const moved = await this.repository.markBroadcast(
      executionId,
      execution.intentId,
      ['signed', 'pending', 'broadcast'],
    );
    // Lost the race to a reconcile that already settled it: report that.
    if (!moved) {
      const current = await this.repository.findExecution(executionId);
      if (current) return executionResponse(current);
    }
    return {
      executionId,
      state: 'broadcast' as const,
      chainSignature: execution.chainSignature,
    };
  }

  /** A sponsored send that may have happened: look it up read-only at Privy. */
  private async recoverSponsored(execution: Execution) {
    const intent = await this.repository.findIntent(execution.intentId);
    const delegation = intent
      ? await this.repository.findIntentDelegation(intent)
      : undefined;
    if (!delegation) return execution;
    let signature: string | undefined;
    try {
      signature = await this.auth.findSponsoredTransaction(
        delegation.walletId,
        execution.id,
      );
    } catch (error) {
      // A failed lookup proves nothing; the reservation stays held.
      logger.warn({
        msg: 'Sponsored transaction lookup failed',
        executionId: execution.id,
        error: error instanceof Error ? error.name : 'Error',
      });
      return execution;
    }
    if (!signature) return execution;
    return (
      (await this.repository.markBroadcast(
        execution.id,
        execution.intentId,
        ['signing', 'pending'],
        signature,
      )) ?? execution
    );
  }

  private async releaseIfUnsent(execution: Execution) {
    const expiredChallenge =
      execution.state === 'challenged' &&
      execution.requestExpiresAt <= new Date();
    let unsent = false;
    if (!expiredChallenge && unsentAndExpired(execution)) {
      const intent = await this.repository.findIntent(execution.intentId);
      unsent =
        !!intent &&
        !(await this.rpc.blockhashValid(
          execution.unsignedTransaction,
          intent.wallet,
          // Checked by unsentAndExpired.
          execution.lastValidBlockHeight!,
        ));
    }
    if (!expiredChallenge && !unsent) return undefined;
    const released = await this.repository.failUnsent(
      execution.id,
      unsent ? ['signing', 'pending'] : ['challenged'],
      unsent ? 'signing_expired' : 'unused_challenge_expired',
    );
    return {
      executionId: execution.id,
      state: released ? ('failed' as const) : ('pending' as const),
    };
  }

  async reconcile(executionId: string) {
    let execution = await this.repository.findExecution(executionId);
    if (!execution) throw new Error('Execution unavailable');
    const sponsored = isSponsoredRequest(execution.privyRequest);
    if (
      sponsored &&
      !execution.chainSignature &&
      (execution.state === 'signing' || execution.state === 'pending')
    )
      execution = await this.recoverSponsored(execution);
    const released = await this.releaseIfUnsent(execution);
    if (released) return released;
    if (!execution.chainSignature) return executionResponse(execution);
    if (execution.state === 'confirmed' || execution.state === 'failed')
      return executionResponse(execution);
    return this.settleOnChain(execution, sponsored);
  }

  private async settleOnChain(execution: Execution, sponsored: boolean) {
    const chainSignature = execution.chainSignature!; // checked by reconcile
    const status = await this.rpc.status(chainSignature);
    if (
      status?.confirmationStatus === 'confirmed' ||
      status?.confirmationStatus === 'finalized'
    ) {
      if (!status.err && sponsored) {
        const intent = await this.repository.findIntent(execution.intentId);
        if (!intent)
          throw new Error('Sponsored execution intent is unavailable');
        await this.rpc.verifySponsored(
          chainSignature,
          execution.unsignedTransaction,
          intent.wallet,
        );
      }
      const outcome = status.err ? 'definite_failure' : 'confirmed';
      const moved = await this.repository.settleLanded(execution, outcome);
      if (!moved) {
        // Another reconcile settled it first; report what it recorded.
        const current = await this.repository.findExecution(execution.id);
        return executionResponse(current ?? execution);
      }
      return status.err
        ? { executionId: execution.id, state: 'failed' as const }
        : {
            executionId: execution.id,
            state: 'confirmed' as const,
            chainSignature,
          };
    }
    const intent = await this.repository.findIntent(execution.intentId);
    if (
      sponsored ||
      !execution.signedTransaction ||
      !execution.lastValidBlockHeight ||
      !intent
    )
      return {
        executionId: execution.id,
        state: 'pending' as const,
        chainSignature,
      };
    if (
      await this.rpc.blockhashValid(
        execution.signedTransaction,
        intent.wallet,
        execution.lastValidBlockHeight,
      )
    )
      return this.broadcast(execution.id);
    // The blockhash expired in a finalized block, so these bytes can no longer
    // land. Look once more, in case they landed just before expiry.
    if (await this.rpc.status(chainSignature))
      return {
        executionId: execution.id,
        state: 'pending' as const,
        chainSignature,
      };
    const failed = await this.repository.settleLanded(
      execution,
      'definite_failure',
      'expired_unlanded',
    );
    return failed
      ? { executionId: execution.id, state: 'failed' as const }
      : executionResponse(
          (await this.repository.findExecution(execution.id)) ?? execution,
        );
  }

  /** One sweep over stale waiting rows, so none depends on a caller polling. */
  async sweep(limit = 25) {
    const waiting = await this.repository.listWaiting(
      new Date(Date.now() - SIGNING_GRACE_MS),
      limit,
    );
    for (const { id } of waiting) {
      try {
        await this.reconcile(id);
      } catch (error) {
        logger.warn({
          msg: 'Delegated execution reconcile failed',
          executionId: id,
          error: error instanceof Error ? error.name : 'Error',
        });
      }
    }
    return waiting.length;
  }
}

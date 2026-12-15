import { createPublicKey, randomUUID, verify } from 'node:crypto';
import { BadRequestException, Logger } from '@nestjs/common';
import {
  formatRequestForAuthorizationSignature,
  generateAuthorizationSignature,
} from '@privy-io/node';
import { USDC_MINT } from '../config/constants';
import { isSponsoredRequest } from '../execution/gas-sponsorship';
import {
  retryOnceOnSlippage,
  slippageExceededMessage,
} from '../execution/simulation-reason';
import {
  reservationNotionalUsd,
  reserveTradeBudget,
  usdMicros,
} from '../mcp-auth/trade-budget';
import { buildGateJupiterRoute } from './gate-jupiter';
import { DelegationInactiveError, SigningHaltedError } from './gate-errors';
import type { PrivyPolicy } from './gate-policy';
import type { GateReconciler } from './gate-reconciler';
import { canonicalRequest, executionResponse } from './gate-response';
import { GateSubmission } from './gate-submission';
import { policyAllowsDestinationAccount } from './policy-stock-coverage';
import type {
  Delegation,
  Execution,
  Intent,
  SignerGateRepository,
} from './signer-gate.repository';
import type {
  SignerGateConfig,
  SignerGateDependencies,
} from './signer-gate.types';

const logger = new Logger('SignerGateSigning');

const CHALLENGE_TTL_MS = 30_000;
const UUID = /^[a-f\d-]{36}$/i;

export type OwnedState = (intentId: string) => Promise<{
  intent: Intent;
  delegation: Delegation;
  policy: PrivyPolicy;
}>;

/** Pure: the API key signed exactly this execution's canonical request. */
export function apiSignatureValid(
  apiPublicKeyDerBase64: string,
  execution: Execution,
  apiSignatureBase64: string,
) {
  const key = createPublicKey({
    key: Buffer.from(apiPublicKeyDerBase64, 'base64'),
    format: 'der',
    type: 'spki',
  });
  return (
    key.asymmetricKeyType === 'ec' &&
    key.asymmetricKeyDetails?.namedCurve === 'prime256v1' &&
    verify(
      'sha256',
      canonicalRequest(execution),
      key,
      Buffer.from(apiSignatureBase64, 'base64'),
    )
  );
}

/** Challenge, requote, abort and complete: everything up to the signature. */
export class GateSigning {
  constructor(
    private readonly config: SignerGateConfig,
    private readonly deps: SignerGateDependencies,
    private readonly repository: SignerGateRepository,
    private readonly reconciler: GateReconciler,
    private readonly ownedState: OwnedState,
  ) {
    this.submission = new GateSubmission(deps, repository, reconciler);
  }

  private readonly submission: GateSubmission;

  private sponsor(policy: PrivyPolicy) {
    return (
      this.config.gasSponsorship === true &&
      !!this.config.simulationPayer &&
      policy.rules.some((rule) => rule.method === 'signAndSendTransaction')
    );
  }

  private assertDestination(
    policy: PrivyPolicy,
    intent: Intent,
    creates: boolean,
  ) {
    if (
      creates &&
      !policyAllowsDestinationAccount(
        policy,
        // A buy intent always names its stock mint (CHECK in migration 0009).
        intent.side === 'buy' ? intent.stockMint! : USDC_MINT,
      )
    )
      throw new Error(
        'Destination account creation is outside the delegated policy',
      );
  }

  private async assertNotHalted() {
    if (await this.repository.signingHalted()) throw new SigningHaltedError();
  }

  async challenge(intentId: string, idempotencyKey: string) {
    if (!UUID.test(intentId) || !/^[A-Za-z0-9_-]{16,64}$/.test(idempotencyKey))
      throw new Error('Invalid intent or idempotency key');
    const { intent, delegation, policy } = await this.ownedState(intentId);
    const existing = await this.repository.findExecutionForIntent(intentId);
    if (existing) {
      if (existing.idempotencyKey !== idempotencyKey)
        throw new Error('Intent was already claimed with another key');
      return this.reconciler.reconcile(existing.id);
    }
    await this.assertNotHalted();
    const sponsored = this.sponsor(policy);
    // One fresh quote at the intent's original slippage. Never a wider limit.
    const built = await retryOnceOnSlippage(() =>
      buildGateJupiterRoute(
        intent,
        this.deps,
        sponsored
          ? { simulationPayer: this.config.simulationPayer }
          : undefined,
      ),
    );
    const fresh = built.value;
    this.assertDestination(policy, intent, fresh.createsDestinationAccount);
    const requestExpiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);
    const executionId = randomUUID();
    const request = this.deps.auth.signingRequest(
      delegation.walletId,
      fresh.transaction,
      executionId,
      requestExpiresAt,
      ...(sponsored && fresh.gasSponsored ? [true] : []),
    );
    const reserved = await reserveTradeBudget(this.deps.db, {
      delegationId: delegation.id,
      intentId: intent.id,
      grantId: intent.grantId,
      clientId: intent.clientId,
      userId: intent.userId,
      walletId: delegation.walletId,
      wallet: intent.wallet,
      idempotencyKey,
      rawInput: fresh.rawInput,
      referenceValueUsd: fresh.referenceValueUsd,
      quotedProceedsUsd: fresh.quotedProceedsUsd,
      execution: {
        id: executionId,
        intentId,
        idempotencyKey,
        unsignedTransaction: fresh.transaction,
        privyRequest: request,
        requestExpiresAt,
        lastValidBlockHeight: fresh.lastValidBlockHeight,
        ...(built.retried ? { errorCode: 'slippage_requote' } : {}),
      },
    });
    if (reserved.status === 'existing') {
      const raced = await this.repository.findExecutionForIntent(intentId);
      if (raced && raced.idempotencyKey === idempotencyKey)
        return executionResponse(raced);
      throw new Error('Claim exists without a matching execution');
    }
    if (reserved.status !== 'reserved')
      throw new Error(`Delegated trade ${reserved.status}`);
    const execution = await this.repository.findExecution(executionId);
    if (!execution) throw new Error('Execution storage unavailable');
    return executionResponse(execution);
  }

  /**
   * Replace one unsigned challenge with a fresh quote at the same slippage.
   * Refuses a second replacement. The caller supplies only an execution id.
   */
  async slippageRetry(executionId: string) {
    if (!UUID.test(executionId)) throw new Error('Invalid execution');
    const execution = await this.repository.findExecution(executionId);
    if (
      !execution ||
      execution.state !== 'challenged' ||
      execution.signedTransaction ||
      execution.chainSignature ||
      execution.requestExpiresAt <= new Date()
    )
      throw new Error('Unsigned challenge unavailable');
    if (execution.errorCode === 'slippage_requote')
      throw new BadRequestException({
        message: slippageExceededMessage(),
        code: 'QUOTE_SLIPPAGE_EXCEEDED',
      });
    const { intent, delegation, policy } = await this.ownedState(
      execution.intentId,
    );
    if (intent.status !== 'executing')
      throw new Error('Prepared intent is unavailable for delegation');
    const sponsored = this.sponsor(policy);
    const fresh = await buildGateJupiterRoute(intent, this.deps, {
      allowExecuting: true,
      ...(sponsored ? { simulationPayer: this.config.simulationPayer } : {}),
    });
    this.assertDestination(policy, intent, fresh.createsDestinationAccount);
    const charge = reservationNotionalUsd(intent, fresh);
    const reservation = await this.repository.findReservation(intent.id);
    if (
      !charge ||
      !reservation ||
      reservation.status !== 'reserved' ||
      usdMicros(charge) > usdMicros(reservation.amountUsd)
    )
      throw new Error('Delegated trade over_budget');
    const requestExpiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);
    const updated = await this.repository.replaceChallenge(execution.id, {
      unsignedTransaction: fresh.transaction,
      privyRequest: this.deps.auth.signingRequest(
        delegation.walletId,
        fresh.transaction,
        execution.id,
        requestExpiresAt,
        ...(sponsored && fresh.gasSponsored ? [true] : []),
      ),
      requestExpiresAt,
      lastValidBlockHeight: fresh.lastValidBlockHeight ?? null,
      errorCode: 'slippage_requote',
    });
    if (!updated) throw new Error('Unsigned challenge unavailable');
    return executionResponse(updated);
  }

  /** Release an unsigned challenge after slippage still fails. Never touches signed bytes. */
  async abortUnsigned(executionId: string) {
    if (!UUID.test(executionId)) throw new Error('Invalid execution');
    const aborted = await this.repository.failUnsent(
      executionId,
      ['challenged'],
      'slippage_exceeded',
    );
    return { aborted, executionId, reason: 'slippage_exceeded' as const };
  }

  /** Every check on the claimed request that needs no write. */
  private async verifyCompletion(
    execution: Execution,
    apiSignatureBase64: string,
  ) {
    if (
      !apiSignatureValid(
        this.config.apiPublicKeyDerBase64,
        execution,
        apiSignatureBase64,
      )
    )
      throw new Error('API authorization signature is invalid');
    const { delegation, policy } = await this.ownedState(execution.intentId);
    const sponsored = isSponsoredRequest(execution.privyRequest);
    if (sponsored && !this.sponsor(policy))
      throw new Error('Gas sponsorship is disabled');
    const expected = this.deps.auth.signingRequest(
      delegation.walletId,
      execution.unsignedTransaction,
      execution.id,
      execution.requestExpiresAt,
      ...(sponsored ? [true] : []),
    );
    if (
      !canonicalRequest(execution).equals(
        Buffer.from(formatRequestForAuthorizationSignature(expected)),
      )
    )
      throw new Error('Privy request differs from the claimed transaction');
    if (
      execution.privyRequest.url !==
      `https://api.privy.io/v1/wallets/${encodeURIComponent(delegation.walletId)}/rpc`
    )
      throw new Error('Privy request wallet changed');
    return { delegation, sponsored };
  }

  /** A claim was refused: report a lost race, or say which guard failed. */
  private async refusedClaim(executionId: string) {
    const current = await this.repository.findExecution(executionId);
    if (current && current.state !== 'challenged')
      return { executionId, state: 'pending' as const };
    if (await this.repository.signingHalted()) throw new SigningHaltedError();
    throw new DelegationInactiveError();
  }

  async complete(executionId: string, apiSignatureBase64: string) {
    const execution = await this.repository.findExecution(executionId);
    if (!execution) throw new Error('Execution unavailable');
    if (execution.state !== 'challenged') return executionResponse(execution);
    if (execution.requestExpiresAt <= new Date())
      throw new Error('Challenge expired; reconcile the reservation');
    const { delegation, sponsored } = await this.verifyCompletion(
      execution,
      apiSignatureBase64,
    );
    // The grant, intent and kill switch are rechecked inside the claim.
    const claimed = await this.repository.claimForSigning(
      executionId,
      delegation.id,
    );
    if (!claimed) return this.refusedClaim(executionId);
    const signatures = [
      apiSignatureBase64,
      generateAuthorizationSignature({
        authorizationPrivateKey: this.config.gatePrivateKeyDerBase64,
        input: canonicalRequest(claimed),
      }),
    ];
    try {
      return sponsored
        ? await this.submission.sendSponsored(claimed, delegation, signatures)
        : await this.submission.signThenBroadcast(
            claimed,
            delegation,
            signatures,
          );
    } catch (error) {
      // Anything unexpected after the claim leaves a recoverable row, never
      // one stuck in `signing`. Reconcile releases it once it cannot land.
      logger.error({
        msg: 'Delegated completion interrupted',
        executionId,
        error: error instanceof Error ? error.name : 'Error',
      });
      await this.repository.markPending(
        executionId,
        ['signing', 'signed'],
        'signing_uncertain',
      );
      throw error;
    }
  }
}

import { Logger } from '@nestjs/common';
import type { ApprovalRpc } from '../execution/approval-rpc.service';
import type { ApiTradeRepository } from './api-trade.repository';

const logger = new Logger('ApiTradeLedger');

const VERIFY_PER_CALL = 10;

type ChainStatus = Awaited<ReturnType<ApprovalRpc['status']>>;

/** Pure: the unsigned transaction an authorization's canonical request carries. */
export function authorizedTransaction(canonicalRequestBase64: string) {
  const request = JSON.parse(
    Buffer.from(canonicalRequestBase64, 'base64').toString('utf8'),
  ) as { body?: { method?: unknown; params?: { transaction?: unknown } } };
  const transaction = request.body?.params?.transaction;
  return {
    sponsored: request.body?.method === 'signAndSendTransaction',
    transaction: typeof transaction === 'string' ? transaction : undefined,
  };
}

/**
 * Pure: whether the chain itself shows these bytes landed with an error. A
 * landed transaction has used its signature, so it can never land again.
 *
 * Absence is never proof. Elapsed time cannot show a blockhash expired (the
 * chain may have stalled), and the only height the API could check against
 * comes from the gate, so an unlanded authorization stays counted.
 */
export function landedWithError(status: ChainStatus) {
  return Boolean(
    status?.err &&
    (status.confirmationStatus === 'confirmed' ||
      status.confirmationStatus === 'finalized'),
  );
}

/**
 * The API's independent spend ledger. Authorizations count for 24 hours
 * unless the API itself verified on chain that the exact bytes it authorized
 * landed and failed. The gate's word alone never frees budget: it only points
 * the API at candidates (its failed rows with signed bytes).
 */
export class ApiTradeLedger {
  constructor(
    private readonly repository: Pick<
      ApiTradeRepository,
      'failureCandidates' | 'recordVerifiedFailure'
    >,
    private readonly rpc: Pick<ApprovalRpc, 'status' | 'validateSigned'>,
  ) {}

  /**
   * Check a few gate-reported failures in the window on chain and record the
   * ones the API can prove. Errors leave the authorization counted.
   */
  async verifyFailures(grantId: string, wallet: string) {
    const candidates = await this.repository.failureCandidates(
      grantId,
      VERIFY_PER_CALL,
    );
    for (const candidate of candidates) {
      try {
        const authorized = authorizedTransaction(
          candidate.canonicalRequestBase64,
        );
        // A sponsored send's signature cannot be bound to its bytes until it lands.
        if (
          authorized.sponsored ||
          !authorized.transaction ||
          !candidate.signedTransaction
        )
          continue;
        // Proves the bytes are the exact message the API authorized, signed by the wallet.
        const signature = this.rpc.validateSigned(
          authorized.transaction,
          candidate.signedTransaction,
          wallet,
        );
        if (!landedWithError(await this.rpc.status(signature))) continue;
        await this.repository.recordVerifiedFailure({
          intentId: candidate.intentId,
          chainSignature: signature,
          reason: 'chain_failure',
        });
      } catch (error) {
        logger.warn({
          msg: 'Could not verify a reported trade failure; it stays counted',
          intentId: candidate.intentId,
          error: error instanceof Error ? error.name : 'Error',
        });
      }
    }
  }
}

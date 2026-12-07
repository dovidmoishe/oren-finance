import { Logger } from '@nestjs/common';
import { and, eq, gt, isNotNull, isNull, notExists, sql } from 'drizzle-orm';
import type { Database } from '../database/database.provider';
import {
  mcpApiTradeAuthorizations,
  mcpApiTradeFailures,
  mcpDelegatedExecutions,
  signingControls,
} from '../database/schema';
import type { ApprovalRpc } from '../execution/approval-rpc.service';
import { DAY_MS } from './grant-duration';

const logger = new Logger('ApiTradeLedger');

/**
 * Long past any blockhash lifetime (about 150 blocks, roughly a minute). A
 * transaction authorized this long ago that is not on chain never will be.
 */
export const UNLANDED_AFTER_MS = 10 * 60_000;
const VERIFY_PER_CALL = 10;

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type Executor = Database | Tx;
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

/** Pure: a definite failure from the chain's own answer, or undefined. */
export function definiteFailure(
  status: ChainStatus,
  authorizedAt: Date,
  now = Date.now(),
): 'chain_failure' | 'expired_unlanded' | undefined {
  if (
    status?.err &&
    (status.confirmationStatus === 'confirmed' ||
      status.confirmationStatus === 'finalized')
  )
    return 'chain_failure';
  if (!status && authorizedAt.getTime() + UNLANDED_AFTER_MS <= now)
    return 'expired_unlanded';
  return undefined;
}

/**
 * The API's independent spend ledger. Authorizations count for 24 hours
 * unless the API itself verified on chain that the exact bytes it authorized
 * failed or can never land. The gate's word alone never frees budget: it
 * only points the API at candidates (its failed rows with signed bytes).
 */
export class ApiTradeLedger {
  constructor(
    private readonly db: Database,
    private readonly rpc: Pick<ApprovalRpc, 'status' | 'validateSigned'>,
  ) {}

  /** Fails closed: a missing control row counts as halted. */
  async signingHalted() {
    const [row] = await this.db
      .select({ halted: signingControls.delegatedSigningHalted })
      .from(signingControls)
      .where(eq(signingControls.id, 1))
      .limit(1);
    return !row || row.halted === true;
  }

  /** Window total for a grant, excluding API-verified failures. */
  async usage(tx: Executor, grantId: string) {
    const [usage] = await tx
      .select({
        total: sql<string>`COALESCE(SUM(${mcpApiTradeAuthorizations.amountUsd}), 0)`,
      })
      .from(mcpApiTradeAuthorizations)
      .where(
        and(
          eq(mcpApiTradeAuthorizations.delegationId, grantId),
          gt(
            mcpApiTradeAuthorizations.createdAt,
            new Date(Date.now() - DAY_MS),
          ),
          notExists(
            tx
              .select({ one: sql`1` })
              .from(mcpApiTradeFailures)
              .where(
                eq(
                  mcpApiTradeFailures.intentId,
                  mcpApiTradeAuthorizations.intentId,
                ),
              ),
          ),
        ),
      );
    return usage.total;
  }

  /**
   * Check a few gate-reported failures in the window on chain and record the
   * ones the API can prove. Errors leave the authorization counted.
   */
  async verifyFailures(grantId: string, wallet: string) {
    const candidates = await this.db
      .select({
        intentId: mcpApiTradeAuthorizations.intentId,
        canonicalRequestBase64:
          mcpApiTradeAuthorizations.canonicalRequestBase64,
        createdAt: mcpApiTradeAuthorizations.createdAt,
        signedTransaction: mcpDelegatedExecutions.signedTransaction,
      })
      .from(mcpApiTradeAuthorizations)
      .innerJoin(
        mcpDelegatedExecutions,
        eq(mcpDelegatedExecutions.id, mcpApiTradeAuthorizations.executionId),
      )
      .leftJoin(
        mcpApiTradeFailures,
        eq(mcpApiTradeFailures.intentId, mcpApiTradeAuthorizations.intentId),
      )
      .where(
        and(
          eq(mcpApiTradeAuthorizations.delegationId, grantId),
          gt(
            mcpApiTradeAuthorizations.createdAt,
            new Date(Date.now() - DAY_MS),
          ),
          eq(mcpDelegatedExecutions.state, 'failed'),
          isNotNull(mcpDelegatedExecutions.signedTransaction),
          isNull(mcpApiTradeFailures.intentId),
        ),
      )
      .limit(VERIFY_PER_CALL);
    for (const candidate of candidates) {
      try {
        const authorized = authorizedTransaction(
          candidate.canonicalRequestBase64,
        );
        // A sponsored send's signature cannot be bound to its bytes until it lands.
        if (authorized.sponsored || !authorized.transaction) continue;
        // Proves the bytes are the exact message the API authorized, signed by the wallet.
        const signature = this.rpc.validateSigned(
          authorized.transaction,
          // Selected with isNotNull above.
          candidate.signedTransaction!,
          wallet,
        );
        const reason = definiteFailure(
          await this.rpc.status(signature),
          candidate.createdAt,
        );
        if (!reason) continue;
        await this.db
          .insert(mcpApiTradeFailures)
          .values({
            intentId: candidate.intentId,
            chainSignature: signature,
            reason,
          })
          .onConflictDoNothing();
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

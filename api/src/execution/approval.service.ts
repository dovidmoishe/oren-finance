import { assertFinancialExecutionEnabled } from '../config/deployment';
import { WithdrawalStocksService } from './withdrawal-stocks.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  Optional,
} from '@nestjs/common';
import {
  ApprovalStateChangedError,
  BroadcastSignatureMismatchError,
} from './approval.errors';
import type {
  PreparedLimitCancel,
  PreparedLimitOrder,
  LimitOrderProposal,
} from '../../types/limit-order';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import {
  PrivyWalletAuth,
  type AuthCredentials,
} from '../auth/privy-wallet-auth';
import { ApprovalRepository, type ApprovalRow } from './approval.repository';
import { ApprovalRpc } from './approval-rpc.service';
import { ExecutionService } from './execution.service';
import { ExecutionRepository } from './execution.repository';
import { LimitOrderRepository } from './limit-order.repository';
import { LimitOrderCache } from './limit-order-cache';
import { QuoteCache } from './quote-cache';
import { publicQuote, type SwapExpectation } from './swap-terms';
import {
  sponsorshipEligible,
  validateSponsoredTransaction,
} from './gas-sponsorship';
import { signingFailureDetails } from '../mcp-auth/signing-outcome';
import {
  APPROVAL_CONFIRMED_HOOK,
  type ApprovalConfirmedHook,
} from './approval-confirmed.hook';

function sponsored(row: ApprovalRow) {
  return row.kind !== 'withdrawal' && row.details.gasSponsorship === true;
}

/**
 * Plain movements of the user's own funds (a withdrawal, or an add to their
 * private balance) are not stock executions: there is no execution row to
 * update, and a prepared one simply expires.
 */
function transfer(row: ApprovalRow) {
  return row.kind === 'withdrawal' || row.kind === 'private_add';
}

function external(row: ApprovalRow) {
  return row.details.signingMode === 'external';
}

export type ApprovalKind = 'swap' | 'limit' | 'cancel';
@Injectable()
export class ApprovalService {
  private readonly logger = new Logger(ApprovalService.name);

  constructor(
    private readonly auth: PrivyWalletAuth,
    private readonly approvals: ApprovalRepository,
    private readonly rpc: ApprovalRpc,
    private readonly execution: ExecutionService,
    private readonly executions: ExecutionRepository,
    private readonly orders: LimitOrderRepository,
    private readonly quotes: QuoteCache,
    private readonly limits: LimitOrderCache,
    @Inject(APP_ENV) private readonly env: AppEnv,
    private readonly withdrawalStocks: WithdrawalStocksService,
    @Optional()
    @Inject(APPROVAL_CONFIRMED_HOOK)
    private readonly onConfirmed?: ApprovalConfirmedHook,
  ) {}

  async prepare(
    authorization: AuthCredentials,
    input: { kind: ApprovalKind; referenceId: string; wallet: string },
  ) {
    assertFinancialExecutionEnabled();
    if (this.env.SOLANA_NETWORK !== 'mainnet')
      throw new ServiceUnavailableException(
        'Server trading is only available on Solana mainnet',
      );
    const owner = await this.auth.requireApprovalWallet(
      authorization,
      input.wallet,
    );
    let prepared: {
      transaction: string;
      executionId: string;
      expiresAt: Date | string;
    };
    let details: Record<string, unknown>;
    let expiresAt = Date.now() + 60_000;
    let expectation: SwapExpectation | undefined;
    if (input.kind === 'swap') {
      // Bind the approval to the quote and bytes prepare actually produced
      // (a refreshed Titan route or the Jupiter fallback), never to a later
      // cache read that a concurrent prepare could have replaced.
      const result = await this.execution.prepareWithQuote(
        {
          quoteId: input.referenceId,
          wallet: input.wallet,
        },
        'direct',
      );
      prepared = result.prepared;
      expectation = result.expectation;
      details = {
        quote: publicQuote(result.quote),
        expectation,
        expiresAfterSlot: result.prepared.expiresAfterSlot,
      };
      expiresAt = Math.min(expiresAt, result.quote.expiresAt.getTime());
    } else if (input.kind === 'limit') {
      const proposal = this.limits.getProposal(input.referenceId);
      prepared = await this.execution.prepareLimitOrder({
        proposalId: proposal.id,
        wallet: input.wallet,
      });
      if (!(prepared as PreparedLimitOrder).orderKey)
        throw new BadRequestException('Limit order address is missing');
      details = {
        proposal,
        orderKey: (prepared as PreparedLimitOrder).orderKey,
      };
    } else {
      const order = await this.orders.findByOrderKey(input.referenceId);
      if (!order || order.walletAddress !== input.wallet)
        throw new ForbiddenException(
          'This limit order does not belong to your wallet',
        );
      prepared = await this.execution.prepareCancelLimitOrder({
        orderKey: input.referenceId,
        wallet: input.wallet,
      });
      details = {
        orderKey: (prepared as PreparedLimitCancel).orderKey,
        ticker: order.ticker,
      };
    }
    const useSponsorship =
      owner.signingMode !== 'external' &&
      this.env.PRIVY_REVIEWED_GAS_SPONSORSHIP === true &&
      sponsorshipEligible(prepared.transaction, input.wallet);
    if (useSponsorship) {
      if (!this.env.PRIVY_GAS_SIMULATION_PAYER)
        throw new ServiceUnavailableException(
          'Gas sponsorship is not configured',
        );
      details.gasSponsorship = true;
      details.gasSimulationPayer = this.env.PRIVY_GAS_SIMULATION_PAYER;
    }
    const feeLamports = await this.rpc.inspect(
      prepared.transaction,
      input.wallet,
      expectation,
      ...(useSponsorship ? [this.env.PRIVY_GAS_SIMULATION_PAYER] : []),
    );
    // The latest blockhash after simulation gives a conservative validity bound
    // for the reviewed transaction without changing its message or blockhash.
    details.blockhashExpiryHeight = await this.rpc.expiryHeight();
    expiresAt = Math.min(expiresAt, new Date(prepared.expiresAt).getTime());
    if (expiresAt <= Date.now())
      throw new BadRequestException('Trade expired. Request a fresh quote.');
    const row = await this.approvals.create({
      userId: owner.userId,
      walletId: owner.walletId,
      wallet: input.wallet,
      kind: input.kind,
      referenceId: input.referenceId,
      executionId: prepared.executionId,
      transaction: prepared.transaction,
      feeLamports,
      expiresAt: new Date(expiresAt),
      details: { ...details, signingMode: owner.signingMode },
    });
    return this.view(row);
  }

  async pending(authorization: AuthCredentials, wallet: string) {
    const userId = await this.auth.requireWallet(authorization, wallet);
    return (await this.approvals.pending(userId, wallet)).map((row) =>
      this.view(row),
    );
  }

  private async owned(
    authorization: AuthCredentials,
    id: string,
    signing = true,
  ) {
    const row = await this.approvals.get(id);
    if (!row) throw new NotFoundException('Approval not found');
    if (signing) {
      const owner = await this.auth.requireApprovalWallet(
        authorization,
        row.wallet,
      );
      if (
        owner.userId !== row.userId ||
        owner.walletId !== row.walletId ||
        (owner.signingMode === 'external') !== external(row)
      )
        throw new ForbiddenException(
          'Approval does not belong to this account',
        );
    } else if (
      (await this.auth.requireWallet(authorization, row.wallet)) !== row.userId
    ) {
      throw new ForbiddenException('Approval does not belong to this account');
    }
    return { row };
  }

  async authorizationRequest(authorization: AuthCredentials, id: string) {
    assertFinancialExecutionEnabled();
    const { row } = await this.owned(authorization, id);
    if (row.status !== 'prepared' || row.expiresAt.getTime() <= Date.now())
      throw new BadRequestException(
        'Approval expired or already processed. Review a fresh quote.',
      );
    if (external(row)) {
      return {
        signingMode: 'external' as const,
        approvalId: row.id,
        wallet: row.wallet,
        transaction: row.transaction,
        expiresAt: row.expiresAt.toISOString(),
        network: 'mainnet' as const,
      };
    }
    return this.auth.signingRequest(
      row.walletId,
      row.transaction,
      row.id,
      row.expiresAt,
      ...(sponsored(row) ? [true] : []),
    );
  }

  async approve(
    authorization: AuthCredentials,
    id: string,
    authorizationSignature?: string,
    signedTransaction?: string,
  ) {
    assertFinancialExecutionEnabled();
    const owned = await this.owned(authorization, id);
    let row = owned.row;
    if (external(row) ? !!authorizationSignature : !!signedTransaction)
      throw new BadRequestException(
        'Use the signing method for the reviewed wallet.',
      );
    if (row.status === 'submitted') {
      if (sponsored(row)) return this.status(authorization, id);
      await this.track(row);
      return this.view(row);
    }
    if (row.status === 'confirmed') return this.view(row);
    if (row.status === 'signing' && sponsored(row))
      return this.status(authorization, id);
    if (row.status === 'signing')
      throw new ConflictException(
        'Your approval is being processed. Check its status before retrying.',
      );
    if (row.status === 'failed')
      throw new BadRequestException(
        'This approval cannot be used again. Request a fresh quote.',
      );
    if (row.status === 'prepared') {
      if (external(row) ? !signedTransaction : !authorizationSignature)
        throw new BadRequestException(
          'Authorize this trade in Oren before confirming.',
        );
      // Reject altered bytes and invalid signatures before claiming the approval.
      if (external(row))
        this.rpc.validateSigned(
          row.transaction,
          signedTransaction!,
          row.wallet,
        );
      if (row.expiresAt.getTime() <= Date.now())
        throw new BadRequestException(
          'Approval expired. Review a fresh quote.',
        );
      // Simulate again immediately before signing, without changing the
      // reviewed bytes, and re-check balances against the reviewed terms.
      if (row.kind === 'swap') await this.assertSlotValid(row);
      await this.rpc.inspect(
        row.transaction,
        row.wallet,
        row.kind === 'swap'
          ? (row.details.expectation as SwapExpectation | undefined)
          : undefined,
        ...(sponsored(row) ? [String(row.details.gasSimulationPayer)] : []),
      );
      if (row.expiresAt.getTime() <= Date.now())
        throw new BadRequestException(
          'Approval expired. Review a fresh quote.',
        );
      if (row.kind === 'withdrawal')
        await this.withdrawalStocks.assertReviewed(row.details);
      const claimed = await this.approvals.claim(row.id);
      if (!claimed)
        throw new ConflictException(
          'An approval is already being processed for your wallet.',
        );
      row = claimed;
      if (sponsored(row)) {
        try {
          const result = await this.auth.sendSponsoredTransaction(
            row.walletId,
            [authorizationSignature!],
            row.transaction,
            row.id,
            row.expiresAt,
          );
          // Preserve the returned hash before any validation or follow-up can fail.
          const sent = await this.approvals.transition(row.id, 'submitted', {
            from: ['signing'],
            set: { signature: result.signature },
          });
          if (!sent) throw new ApprovalStateChangedError(row.id, 'submitted');
          row = sent;
          if (result.signedTransaction) {
            validateSponsoredTransaction(
              row.transaction,
              result.signedTransaction,
              row.wallet,
              result.signature,
            );
            row =
              (await this.approvals.storeSignedTransaction(
                row.id,
                result.signedTransaction,
                'submitted',
              )) ?? row;
          }
          return this.status(authorization, id);
        } catch (error) {
          const failure = signingFailureDetails(error);
          // Only explicit request rejection before a hash is known is safe to release.
          if (
            !row.signature &&
            /^privy_rejected_(400|401|403|404|422)$/.test(failure.errorCode)
          )
            await this.approvals.transition(row.id, 'failed', {
              from: ['signing'],
            });
          return {
            ...this.view((await this.approvals.get(row.id)) ?? row),
            message:
              'Checking the sponsored trade. Keep this approval; do not create another trade until it is resolved.',
          };
        }
      }
      try {
        const signed = external(row)
          ? signedTransaction!
          : await this.auth.signTransaction(
              row.walletId,
              authorizationSignature!,
              row.transaction,
              row.id,
              row.expiresAt,
            );
        if (row.expiresAt.getTime() <= Date.now())
          throw new BadRequestException(
            'Approval expired before signing completed. No transaction was submitted.',
          );
        const signature = this.rpc.validateSigned(
          row.transaction,
          signed,
          row.wallet,
        );
        // Persist signed bytes before the first network submission; retry only these bytes.
        const persisted = await this.approvals.transition(row.id, 'signed', {
          from: ['signing'],
          set: { signedTransaction: signed, signature },
        });
        if (!persisted)
          throw new BadRequestException(
            'Approval expired before submission. Review the trade again.',
          );
        row = persisted;
      } catch (error) {
        await this.approvals.transition(row.id, 'failed', {
          from: ['signing'],
        });
        throw error;
      }
    }
    if (!row.signedTransaction || !row.signature)
      throw new ConflictException('Approval is still being processed.');
    try {
      const signature = await this.rpc.broadcast(row.signedTransaction);
      if (signature !== row.signature)
        throw new BroadcastSignatureMismatchError();
      row =
        (await this.approvals.transition(row.id, 'submitted', {
          from: ['signed'],
        })) ??
        (await this.approvals.get(row.id)) ??
        row;
      await this.track(row);
    } catch (error) {
      // A network timeout does not prove rejection. Keep signed bytes for an identical retry.
      this.logger.warn(
        `Approval broadcast unconfirmed; left pending: approvalId=${row.id} error=${error instanceof Error ? error.name : 'Error'}`,
      );
      return {
        ...this.view(row),
        message:
          'Submission is pending. Check status or retry this same approval; do not create another trade.',
      };
    }
    return this.view(row);
  }

  async status(authorization: AuthCredentials, id: string) {
    assertFinancialExecutionEnabled();
    let { row } = await this.owned(authorization, id, false);
    if (
      transfer(row) &&
      row.status === 'prepared' &&
      row.expiresAt.getTime() <= Date.now()
    )
      row =
        (await this.approvals.transition(row.id, 'failed', {
          from: ['prepared'],
        })) ??
        (await this.approvals.get(row.id)) ??
        row;
    if (row.status === 'signing' && sponsored(row)) {
      try {
        const signature = await this.auth.findSponsoredTransaction(
          row.walletId,
          row.id,
        );
        if (signature)
          row =
            (await this.approvals.transition(row.id, 'submitted', {
              from: ['signing'],
              set: { signature },
            })) ?? row;
      } catch (error) {
        // Keep ambiguous broadcasts pending, including after original blockhash expiry.
        this.logger.warn(
          `Sponsored transaction lookup failed: approvalId=${row.id} error=${error instanceof Error ? error.name : 'Error'}`,
        );
      }
    }
    if (
      row.status === 'signing' &&
      !sponsored(row) &&
      row.expiresAt.getTime() <= Date.now()
    )
      row =
        (await this.approvals.transition(row.id, 'failed', {
          from: ['signing'],
        })) ??
        (await this.approvals.get(row.id)) ??
        row;
    if (
      row.signature &&
      (row.status === 'signed' || row.status === 'submitted')
    ) {
      const status = await this.rpc.status(row.signature);
      if (status?.err) row = await this.settle(row, 'failed');
      else if (
        !status &&
        !sponsored(row) &&
        !(await this.rpc.blockhashValid(
          row.transaction,
          row.wallet,
          Number(row.details.blockhashExpiryHeight),
        ))
      )
        row = await this.settle(row, 'failed');
      else if (
        status &&
        ['confirmed', 'finalized'].includes(status.confirmationStatus ?? '')
      ) {
        const confirmedSignature = row.signature;
        if (sponsored(row)) {
          // A provider hash alone does not prove the authorized instructions landed.
          const signed = await this.rpc.verifySponsored(
            row.signature,
            row.transaction,
            row.wallet,
          );
          if (!row.signedTransaction)
            row =
              (await this.approvals.storeSignedTransaction(
                row.id,
                signed,
                'submitted',
              )) ?? row;
        }
        await this.track(row);
        if (row.kind === 'limit') {
          const p = row.details.proposal as LimitOrderProposal;
          await this.orders.upsert({
            walletAddress: row.wallet,
            orderKey: String(row.details.orderKey),
            side: p.side,
            assetId: p.assetId,
            ticker: p.ticker,
            inputMint: p.inputMint,
            outputMint: p.outputMint,
            makingAmount: p.makingAmount,
            takingAmount: p.takingAmount,
            limitPriceUsd: p.limitPriceUsd,
            amountUsd: p.amountUsd,
            status: 'open',
            basis: p.basis,
            openSignature: confirmedSignature,
            expiredAt: new Date(p.expiredAt * 1000),
          });
        } else if (row.kind === 'cancel') {
          await this.orders.updateStatus(
            String(row.details.orderKey),
            {
              status: 'cancelled',
              closeSignature: confirmedSignature,
            },
            row.wallet,
          );
        }
        if (row.kind !== 'swap' && !transfer(row))
          await this.executions.transitionStatus(row.executionId, 'confirmed', {
            from: ['awaiting_signature', 'submitted'],
            transactionSignature: confirmedSignature,
          });
        const settled = await this.approvals.transition(row.id, 'confirmed', {
          from: ['signed', 'submitted'],
        });
        // Another status check confirmed it first; it already ran the hook.
        if (!settled)
          return this.view((await this.approvals.get(row.id)) ?? row);
        row = settled;
        const confirmed = row;
        if (this.onConfirmed)
          // Follow-ups such as partner reporting must not fail a confirmed approval.
          void this.onConfirmed(confirmed).catch((error: unknown) =>
            this.logger.warn(
              `Approval confirmed hook failed: approvalId=${confirmed.id} error=${error instanceof Error ? error.name : 'Error'}`,
            ),
          );
      }
    }
    return this.view(row);
  }

  /** signed/submitted -> final. A lost race returns the row as the winner left it. */
  private async settle(row: ApprovalRow, to: 'failed' | 'confirmed') {
    return (
      (await this.approvals.transition(row.id, to, {
        from: ['signed', 'submitted'],
      })) ??
      (await this.approvals.get(row.id)) ??
      row
    );
  }

  /** Titan routes carry a slot after which their on-chain state is stale. */
  private async assertSlotValid(row: ApprovalRow) {
    const expiresAfterSlot = Number(row.details.expiresAfterSlot);
    if (!Number.isSafeInteger(expiresAfterSlot) || expiresAfterSlot <= 0)
      return;
    if ((await this.rpc.currentSlot()) > expiresAfterSlot)
      throw new BadRequestException('Approval expired. Review a fresh quote.');
  }

  private async track(row: ApprovalRow) {
    // Transfers are not stock executions; onchain portfolio activity records them.
    if (transfer(row)) return;
    if (!row.signature) return;
    const execution = await this.executions.findById(row.executionId);
    if (execution?.status === 'confirmed' || execution?.status === 'failed')
      return;
    if (row.kind === 'swap')
      await this.executions.submitAndEnqueue({
        executionId: row.executionId,
        walletAddress: row.wallet,
        transactionSignature: row.signature,
      });
    else
      await this.executions.transitionStatus(row.executionId, 'submitted', {
        from: ['awaiting_signature'],
        transactionSignature: row.signature,
      });
  }
  private view(row: ApprovalRow) {
    return {
      id: row.id,
      kind: row.kind,
      referenceId: row.referenceId,
      wallet: row.wallet,
      executionId: row.executionId,
      status: row.status,
      signature: row.signature ?? undefined,
      details: row.details,
      feeLamports: row.feeLamports,
      expiresAt: row.expiresAt.toISOString(),
    };
  }
}

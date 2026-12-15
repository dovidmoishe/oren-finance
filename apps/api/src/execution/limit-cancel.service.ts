import { assertFinancialExecutionEnabled } from '../config/deployment';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { PreparedLimitCancel } from '../../types/limit-order';
import { PENDING_EXECUTION_TTL_MS } from '../config/constants';
import { JupiterBadRequestError } from '../common/errors/provider.errors';
import { ExecutionRepository } from './execution.repository';
import { JupiterTriggerClient } from './jupiter/jupiter-trigger.client';
import { LimitOrderCache } from './limit-order-cache';
import {
  LimitOrderRepository,
  type LimitOrderRow,
} from './limit-order.repository';
import { OnchainTransactions } from './onchain-transaction';
import { assertWallet } from './wallet-input';

/** Cancel an indexed Jupiter Trigger order: prepare the tx, then confirm it. */
@Injectable()
export class LimitCancelService {
  constructor(
    private readonly trigger: JupiterTriggerClient,
    private readonly cache: LimitOrderCache,
    private readonly orders: LimitOrderRepository,
    private readonly executions: ExecutionRepository,
    private readonly onchain: OnchainTransactions,
  ) {}

  async prepareCancelLimitOrder(input: {
    orderKey: string;
    wallet: string;
  }): Promise<PreparedLimitCancel> {
    assertFinancialExecutionEnabled();
    const wallet = assertWallet(input.wallet);
    if (!input.orderKey?.trim()) {
      throw new BadRequestException('orderKey is required');
    }
    const orderKey = input.orderKey.trim();
    const indexed = await this.ownedOrder(orderKey, wallet);

    const cancelled = await this.trigger.cancelOrder({
      maker: wallet,
      order: orderKey,
      computeUnitPrice: 'auto',
    });
    if (!cancelled.requestId || !cancelled.transaction) {
      throw new JupiterBadRequestError(
        cancelled.error ??
          cancelled.cause ??
          'Jupiter Trigger cancelOrder returned no transaction',
      );
    }

    const row = await this.executions.insert({
      walletAddress: wallet,
      type: 'limit_cancel',
      assetId: indexed.assetId ?? undefined,
      ticker: indexed.ticker ?? undefined,
      tokenMint:
        indexed.side === 'buy' ? indexed.outputMint : indexed.inputMint,
      provider: 'jupiter-trigger',
      status: 'awaiting_signature',
      preparedTransaction: cancelled.transaction,
    });

    const prepared: PreparedLimitCancel = {
      orderKey,
      wallet,
      transaction: cancelled.transaction,
      requestId: cancelled.requestId,
      provider: 'jupiter-trigger',
      expiresAt: new Date(Date.now() + PENDING_EXECUTION_TTL_MS),
      executionId: row.id,
    };
    this.cache.setCancel(prepared);
    return prepared;
  }

  async confirmCancelLimitOrder(input: {
    orderKey: string;
    wallet: string;
    signature: string;
  }): Promise<{
    orderKey: string;
    wallet: string;
    signature: string;
    status: 'cancelled';
  }> {
    assertFinancialExecutionEnabled();
    const wallet = assertWallet(input.wallet);
    if (!input.orderKey?.trim()) {
      throw new BadRequestException('orderKey is required');
    }
    if (!input.signature?.trim()) {
      throw new BadRequestException('signature is required');
    }

    const orderKey = input.orderKey.trim();
    const prepared = this.cache.getCancel(orderKey);
    if (prepared.wallet !== wallet) {
      throw new ForbiddenException(
        'This cancellation was prepared for a different wallet',
      );
    }
    if (!prepared.transaction) {
      throw new BadRequestException('Prepared transaction expired');
    }
    await this.ownedOrder(orderKey, wallet);
    const signature = input.signature.trim();
    await this.onchain.assertPreparedTransaction(
      signature,
      wallet,
      prepared.transaction,
      orderKey,
    );
    if (
      !(await this.executions.confirmVerified(prepared.executionId, signature))
    )
      throw new ConflictException(
        'This cancellation was already settled with another transaction.',
      );
    const cancelled = await this.orders.updateStatus(
      orderKey,
      { status: 'cancelled', closeSignature: signature },
      wallet,
    );
    if (!cancelled) {
      // Lost the race: the poller or another confirm closed it first.
      const current = await this.ownedOrder(orderKey, wallet);
      if (current.status !== 'cancelled')
        throw new ConflictException(
          `This limit order is already ${current.status}.`,
        );
    }
    this.cache.deleteCancel(orderKey);

    return { orderKey, wallet, signature, status: 'cancelled' };
  }

  private async ownedOrder(
    orderKey: string,
    wallet: string,
  ): Promise<LimitOrderRow> {
    const indexed = await this.orders.findByOrderKey(orderKey);
    if (!indexed || indexed.walletAddress !== wallet) {
      throw new ForbiddenException(
        'This limit order does not belong to your wallet',
      );
    }
    return indexed;
  }
}

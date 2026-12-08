import { assertFinancialExecutionEnabled } from '../config/deployment';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import type {
  LimitOrderIntent,
  LimitOrderProposal,
  LimitOrderRecord,
  PreparedLimitOrder,
} from '../../types/limit-order';
import {
  PENDING_EXECUTION_TTL_MS,
  USDC_DECIMALS,
  USDC_MINT,
} from '../config/constants';
import {
  JupiterBadRequestError,
  TokensNotFoundError,
} from '../common/errors/provider.errors';
import { marketSessionForTrade } from '../market/us-market-session';
import { PortfolioService } from '../portfolio/portfolio.service';
import { ExecutionRepository } from './execution.repository';
import { JupiterTriggerClient } from './jupiter/jupiter-trigger.client';
import {
  computeLimitOrderAmounts,
  defaultLimitExpiredAt,
} from './jupiter/limit-order-math';
import { LimitOrderCache } from './limit-order-cache';
import {
  mapJupiterOrderStatus,
  mergeTriggerOrder,
} from './limit-order-records';
import { LimitOrderRepository } from './limit-order.repository';
import { OnchainTransactions } from './onchain-transaction';
import { QuoteService } from './quote.service';
import { VariantSelector } from './variant-selector';
import { assertWallet } from './wallet-input';

/** Jupiter Trigger limit orders: propose, prepare, confirm and list. */
@Injectable()
export class LimitOrderService {
  private readonly logger = new Logger(LimitOrderService.name);

  constructor(
    private readonly trigger: JupiterTriggerClient,
    private readonly selector: VariantSelector,
    private readonly quotes: QuoteService,
    private readonly cache: LimitOrderCache,
    private readonly orders: LimitOrderRepository,
    private readonly executions: ExecutionRepository,
    private readonly portfolio: PortfolioService,
    private readonly onchain: OnchainTransactions,
  ) {}

  async proposeLimitOrder(
    intent: LimitOrderIntent,
  ): Promise<LimitOrderProposal> {
    const amount = assertLimitIntent(intent);
    const equity = await this.quotes.resolveEquity(
      intent.assetId,
      intent.ticker,
    );
    const candidates = this.selector.pickCandidates(
      equity,
      intent.preferredMint,
    );
    if (candidates.length === 0) {
      throw new TokensNotFoundError(
        `No tradable variants for ${equity.ticker}`,
      );
    }
    const variant = await this.selector.withDecimals(candidates[0]);

    let rates: ReturnType<typeof computeLimitOrderAmounts>;
    try {
      rates = computeLimitOrderAmounts({
        side: intent.side,
        amount,
        limitPriceUsd: intent.limitPriceUsd,
        stockDecimals: variant.decimals ?? USDC_DECIMALS,
        stockMultiplier: variant.uiMultiplier,
        marketPriceUsd: equity.price,
      });
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Invalid limit order amounts',
      );
    }

    const buy = intent.side === 'buy';
    const proposal: LimitOrderProposal = {
      id: randomUUID(),
      side: intent.side,
      assetId: equity.id,
      ticker: equity.ticker,
      variant,
      inputMint: buy ? USDC_MINT : variant.mint,
      outputMint: buy ? variant.mint : USDC_MINT,
      inputSymbol: buy ? 'USDC' : variant.symbol,
      outputSymbol: buy ? variant.symbol : 'USDC',
      makingAmount: rates.makingAmount,
      takingAmount: rates.takingAmount,
      makingAmountRaw: rates.makingAmountRaw,
      takingAmountRaw: rates.takingAmountRaw,
      limitPriceUsd: intent.limitPriceUsd,
      amountUsd: rates.amountUsd,
      marketPriceUsd: equity.price,
      wouldFillImmediately: rates.wouldFillImmediately,
      basis: intent.basis,
      expiredAt: intent.expiredAt ?? defaultLimitExpiredAt(),
      slippageBps: intent.slippageBps ?? 0,
      provider: 'jupiter-trigger',
      marketSession: marketSessionForTrade({
        kind: 'limit',
        liquidityUsd: variant.liquidity,
      }),
      createdAt: new Date(),
    };

    this.cache.setProposal(proposal);
    return proposal;
  }

  async prepareLimitOrder(
    input: {
      proposalId: string;
      wallet: string;
    },
    rewardUserId?: string,
  ): Promise<PreparedLimitOrder> {
    assertFinancialExecutionEnabled();
    const wallet = assertWallet(input.wallet);
    if (!input.proposalId?.trim()) {
      throw new BadRequestException('proposalId is required');
    }

    const proposal = this.cache.getProposal(input.proposalId);
    const created = await this.trigger.createOrder({
      inputMint: proposal.inputMint,
      outputMint: proposal.outputMint,
      maker: wallet,
      payer: wallet,
      params: {
        makingAmount: proposal.makingAmountRaw,
        takingAmount: proposal.takingAmountRaw,
        expiredAt: String(proposal.expiredAt),
        ...(proposal.slippageBps > 0
          ? { slippageBps: String(proposal.slippageBps) }
          : {}),
      },
      computeUnitPrice: 'auto',
    });

    if (!created.requestId || !created.transaction) {
      throw new JupiterBadRequestError(
        created.error ??
          created.cause ??
          'Jupiter Trigger createOrder returned no transaction',
      );
    }

    const row = await this.executions.insert({
      rewardUserId,
      walletAddress: wallet,
      type: proposal.side === 'buy' ? 'limit_buy' : 'limit_sell',
      assetId: proposal.assetId,
      ticker: proposal.ticker,
      tokenMint: proposal.variant.mint,
      inputAsset: proposal.inputMint,
      outputAsset: proposal.outputMint,
      amount:
        proposal.side === 'buy' ? proposal.takingAmount : proposal.makingAmount,
      amountUsd: proposal.amountUsd,
      provider: proposal.provider,
      featureSource: 'limit_order',
      status: 'awaiting_signature',
      preparedTransaction: created.transaction,
    });

    const prepared: PreparedLimitOrder = {
      proposalId: proposal.id,
      wallet,
      transaction: created.transaction,
      requestId: created.requestId,
      orderKey: created.order,
      provider: proposal.provider,
      expiresAt: new Date(Date.now() + PENDING_EXECUTION_TTL_MS),
      executionId: row.id,
    };
    this.cache.attachPrepared(prepared);
    return prepared;
  }

  async confirmLimitOrder(input: {
    proposalId: string;
    wallet: string;
    signature: string;
    orderKey?: string;
  }): Promise<{
    proposalId: string;
    wallet: string;
    signature: string;
    orderKey: string;
    status: 'confirmed';
    portfolioRefreshed: boolean;
  }> {
    assertFinancialExecutionEnabled();
    const wallet = assertWallet(input.wallet);
    if (!input.proposalId?.trim()) {
      throw new BadRequestException('proposalId is required');
    }
    if (!input.signature?.trim()) {
      throw new BadRequestException('signature is required');
    }

    const proposal = this.cache.getProposal(input.proposalId);
    const prepared = this.cache.getPrepared(input.proposalId);
    if (prepared.wallet !== wallet) {
      throw new ForbiddenException(
        'This limit order was prepared for a different wallet',
      );
    }
    // The order account comes from Jupiter's prepare response, never the caller.
    const orderKey = prepared.orderKey;
    if (!orderKey) {
      throw new BadRequestException(
        'orderKey is required to persist the limit order',
      );
    }
    if (input.orderKey?.trim() && input.orderKey.trim() !== orderKey) {
      throw new BadRequestException(
        'orderKey does not match the prepared order',
      );
    }
    if (!prepared.transaction) {
      throw new BadRequestException('Prepared transaction expired');
    }
    const signature = input.signature.trim();
    await this.onchain.assertPreparedTransaction(
      signature,
      wallet,
      prepared.transaction,
      orderKey,
    );
    const existing = await this.orders.findByOrderKey(orderKey);
    if (existing && existing.walletAddress !== wallet) {
      throw new ForbiddenException(
        'This limit order does not belong to your wallet',
      );
    }

    if (
      !(await this.executions.confirmVerified(prepared.executionId, signature))
    )
      throw new ConflictException(
        'This limit order was already settled with another transaction.',
      );

    await this.orders.upsert({
      walletAddress: wallet,
      orderKey,
      side: proposal.side,
      assetId: proposal.assetId,
      ticker: proposal.ticker,
      inputMint: proposal.inputMint,
      outputMint: proposal.outputMint,
      makingAmount: proposal.makingAmount,
      takingAmount: proposal.takingAmount,
      limitPriceUsd: proposal.limitPriceUsd,
      amountUsd: proposal.amountUsd,
      status: 'open',
      basis: proposal.basis,
      openSignature: signature,
      expiredAt: new Date(proposal.expiredAt * 1000),
    });

    this.cache.deleteProposal(input.proposalId);

    return {
      proposalId: input.proposalId,
      wallet,
      signature,
      orderKey,
      status: 'confirmed',
      portfolioRefreshed: await this.refreshPortfolio(wallet),
    };
  }

  /** Indexed orders overlaid with Jupiter's live view; indexed rows if Jupiter fails. */
  async listLimitOrders(
    wallet: string,
    options?: { includeHistory?: boolean },
  ): Promise<LimitOrderRecord[]> {
    const address = assertWallet(wallet);
    const indexed = await this.orders.listByWallet(address);
    const byKey = new Map(
      indexed.map((row) => [row.orderKey, this.orders.toRecord(row)]),
    );

    try {
      const active = await this.trigger.getTriggerOrders({
        user: address,
        orderStatus: 'active',
      });
      for (const order of active.orders ?? [])
        byKey.set(
          order.orderKey,
          mergeTriggerOrder(address, order, byKey.get(order.orderKey), 'open'),
        );

      if (options?.includeHistory) {
        const history = await this.trigger.getTriggerOrders({
          user: address,
          orderStatus: 'history',
        });
        for (const order of history.orders ?? [])
          byKey.set(
            order.orderKey,
            mergeTriggerOrder(
              address,
              order,
              byKey.get(order.orderKey),
              mapJupiterOrderStatus(order.status),
            ),
          );
      }
    } catch (err) {
      this.logger.warn(
        `Jupiter Trigger list failed, falling back to indexed rows: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }

    return [...byKey.values()].sort(
      (left, right) => right.createdAt.getTime() - left.createdAt.getTime(),
    );
  }

  /** Best-effort warm of the portfolio after a confirm; failure is logged. */
  private async refreshPortfolio(wallet: string): Promise<boolean> {
    try {
      await this.portfolio.getPortfolio(wallet);
      return true;
    } catch (err) {
      this.logger.warn(
        `Post-limit-confirm portfolio refresh failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return false;
    }
  }
}

/** Validates a limit intent and returns its amount (USD for buys, shares for sells). */
function assertLimitIntent(intent: LimitOrderIntent): number {
  if (!intent?.side || (intent.side !== 'buy' && intent.side !== 'sell')) {
    throw new BadRequestException('side must be "buy" or "sell"');
  }
  if (!intent.ticker && !intent.assetId) {
    throw new BadRequestException('ticker or assetId is required');
  }
  if (!Number.isFinite(intent.limitPriceUsd) || intent.limitPriceUsd <= 0) {
    throw new BadRequestException('limitPriceUsd must be > 0');
  }
  if (intent.side === 'buy') {
    if (intent.amountUsd === undefined || intent.amountUsd <= 0) {
      throw new BadRequestException('amountUsd must be > 0 for buys');
    }
    return intent.amountUsd;
  }
  if (intent.amount === undefined || intent.amount <= 0) {
    throw new BadRequestException('amount must be > 0 for sells');
  }
  return intent.amount;
}

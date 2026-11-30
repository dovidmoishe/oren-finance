import { Injectable } from '@nestjs/common';
import { assertFinancialExecutionEnabled } from '../config/deployment';
import type {
  PostExecutionConfirmResponse,
  PostExecutionPrepareRequest,
} from '../../types/api';
import type {
  Basket,
  BasketCandidate,
  ExecutionFeature,
  PreparedBasketPurchase,
  PreparedTransaction,
  QuoteRequest,
  TradeIntent,
} from '../../types/execution';
import type {
  LimitOrderIntent,
  LimitOrderProposal,
  LimitOrderRecord,
  PreparedLimitCancel,
  PreparedLimitOrder,
} from '../../types/limit-order';
import type { Quote } from '../../types/quote';
import { BasketService } from './basket.service';
import { LimitCancelService } from './limit-cancel.service';
import { LimitOrderService } from './limit-order.service';
import { QuoteService } from './quote.service';
import {
  SwapExecutionService,
  type PreparedSwap,
} from './swap-execution.service';

/**
 * The execution module's public surface for controllers, MCP and agent tools.
 * Each concern lives in its own service; this class only delegates, so
 * callers keep one stable entry point. Money paths are gated here as well as
 * in each service, before any dependency is touched.
 */
@Injectable()
export class ExecutionService {
  constructor(
    private readonly quotes: QuoteService,
    private readonly swaps: SwapExecutionService,
    private readonly baskets: BasketService,
    private readonly limits: LimitOrderService,
    private readonly cancels: LimitCancelService,
  ) {}

  getQuote(body: TradeIntent | QuoteRequest): Promise<Quote> {
    return this.quotes.getQuote(body);
  }

  getQuoteForMint(
    intent: TradeIntent & { preferredMint: string },
  ): Promise<Quote> {
    return this.quotes.getQuoteForMint(intent);
  }

  prepareFreshQuote(
    input: Parameters<SwapExecutionService['prepareFreshQuote']>[0],
  ): Promise<PreparedSwap> {
    return this.swaps.prepareFreshQuote(input);
  }

  async prepare(
    input: PostExecutionPrepareRequest,
    featureSource: ExecutionFeature = 'direct',
    rewardUserId?: string,
  ): Promise<PreparedTransaction> {
    assertFinancialExecutionEnabled();
    return this.swaps.prepare(input, featureSource, rewardUserId);
  }

  async prepareWithQuote(
    input: PostExecutionPrepareRequest,
    featureSource: ExecutionFeature = 'direct',
  ): Promise<PreparedSwap> {
    assertFinancialExecutionEnabled();
    return this.swaps.prepareWithQuote(input, featureSource);
  }

  async confirm(
    input: {
      executionId?: string;
      quoteId: string;
      wallet: string;
      signature: string;
    },
    confirmedUserId?: string,
  ): Promise<PostExecutionConfirmResponse> {
    assertFinancialExecutionEnabled();
    return this.swaps.confirm(input, confirmedUserId);
  }

  getExecutionStatus(
    executionId: string,
    ownsWallet: (wallet: string) => boolean,
  ) {
    return this.swaps.getExecutionStatus(executionId, ownsWallet);
  }

  createBasket(input: {
    amountUsd: number;
    prompt: string;
    wallet?: string;
    candidates?: BasketCandidate[];
  }): Promise<Basket> {
    return this.baskets.createBasket(input);
  }

  createBasketFromAllocations(
    input: Parameters<BasketService['createBasketFromAllocations']>[0],
  ): Basket {
    return this.baskets.createBasketFromAllocations(input);
  }

  async prepareBasketPurchase(input: {
    basketId: string;
    wallet: string;
  }): Promise<PreparedBasketPurchase> {
    assertFinancialExecutionEnabled();
    return this.baskets.prepareBasketPurchase(input);
  }

  proposeLimitOrder(intent: LimitOrderIntent): Promise<LimitOrderProposal> {
    return this.limits.proposeLimitOrder(intent);
  }

  async prepareLimitOrder(
    input: {
      proposalId: string;
      wallet: string;
    },
    rewardUserId?: string,
  ): Promise<PreparedLimitOrder> {
    assertFinancialExecutionEnabled();
    return this.limits.prepareLimitOrder(input, rewardUserId);
  }

  async confirmLimitOrder(
    input: Parameters<LimitOrderService['confirmLimitOrder']>[0],
  ) {
    assertFinancialExecutionEnabled();
    return this.limits.confirmLimitOrder(input);
  }

  listLimitOrders(
    wallet: string,
    options?: { includeHistory?: boolean },
  ): Promise<LimitOrderRecord[]> {
    return this.limits.listLimitOrders(wallet, options);
  }

  async prepareCancelLimitOrder(input: {
    orderKey: string;
    wallet: string;
  }): Promise<PreparedLimitCancel> {
    assertFinancialExecutionEnabled();
    return this.cancels.prepareCancelLimitOrder(input);
  }

  async confirmCancelLimitOrder(
    input: Parameters<LimitCancelService['confirmCancelLimitOrder']>[0],
  ) {
    assertFinancialExecutionEnabled();
    return this.cancels.confirmCancelLimitOrder(input);
  }
}

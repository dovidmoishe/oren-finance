import { assertFinancialExecutionEnabled } from '../config/deployment';
import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type {
  Basket,
  BasketCandidate,
  BasketLegProgress,
  ExecutionFeature,
  PreparedBasketPurchase,
  PreparedTransaction,
} from '../../types/execution';
import { MIN_BASKET_LEG_USD } from '../config/constants';
import { PriceMovedError } from '../common/errors/provider.errors';
import { IntelligenceService } from '../intelligence/intelligence.service';
import { marketSessionForTrade } from '../market/us-market-session';
import {
  allocateBasket,
  buildBasketRationale,
  buildBasketThesis,
  clampInt,
  normalizeCandidates,
  parseRequestedCount,
  riskLabelFromCandidates,
  roundHundredths,
} from './basket-allocation';
import { BasketCache } from './basket-cache';
import { QuoteService } from './quote.service';
import { SwapExecutionService } from './swap-execution.service';
import { publicQuote } from './swap-terms';
import { assertWallet } from './wallet-input';

/** Build baskets from deterministic opportunity data and prepare their legs. */
@Injectable()
export class BasketService {
  constructor(
    private readonly baskets: BasketCache,
    private readonly intelligence: IntelligenceService,
    private readonly quotes: QuoteService,
    private readonly swaps: SwapExecutionService,
  ) {}

  async createBasket(input: {
    amountUsd: number;
    prompt: string;
    wallet?: string;
    candidates?: BasketCandidate[];
  }): Promise<Basket> {
    const amountUsd = Number(input.amountUsd);
    if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
      throw new BadRequestException('amountUsd must be > 0');
    }
    if (!input.prompt?.trim()) {
      throw new BadRequestException('prompt is required');
    }

    const count = clampInt(parseRequestedCount(input.prompt) ?? 3, 2, 5);
    if (amountUsd < count * MIN_BASKET_LEG_USD) {
      throw new BadRequestException(
        `amountUsd must be at least ${count * MIN_BASKET_LEG_USD} for ${count} basket legs`,
      );
    }

    const candidates =
      input.candidates && input.candidates.length > 0
        ? input.candidates
        : await this.intelligence.getOpportunities({
            limit: Math.max(count, 5),
          });
    const selected = normalizeCandidates(candidates).slice(0, count);

    if (selected.length === 0) {
      throw new BadRequestException('No basket candidates available');
    }
    if (
      selected.length < count &&
      amountUsd < selected.length * MIN_BASKET_LEG_USD
    ) {
      throw new BadRequestException(
        'Not enough amountUsd for available basket legs',
      );
    }

    const allocations = allocateBasket(amountUsd, selected).map(
      ({ candidate, amountUsd: legAmount, weightPercent }) => ({
        assetId: candidate.assetId,
        ticker: candidate.ticker,
        name: candidate.name,
        amountUsd: legAmount,
        weightPercent,
        opportunityScore: candidate.opportunityScore,
        rationale: buildBasketRationale(candidate),
      }),
    );

    const basket: Basket = {
      id: randomUUID(),
      totalAmountUsd: roundHundredths(
        allocations.reduce((sum, allocation) => sum + allocation.amountUsd, 0),
      ),
      allocations,
      thesis: buildBasketThesis(input.prompt, allocations.length),
      riskLabel: riskLabelFromCandidates(selected),
      featureSource: 'basket',
      marketSession: marketSessionForTrade({ kind: 'market' }),
      createdAt: new Date(),
    };

    this.baskets.set(basket);
    return basket;
  }

  createBasketFromAllocations(input: {
    totalAmountUsd: number;
    allocations: Basket['allocations'];
    thesis: string;
    riskLabel?: Basket['riskLabel'];
    featureSource?: Extract<
      ExecutionFeature,
      'basket' | 'copy_trade' | 'x_card'
    >;
  }): Basket {
    const totalAmountUsd = Number(input.totalAmountUsd);
    if (!Number.isFinite(totalAmountUsd) || totalAmountUsd <= 0) {
      throw new BadRequestException('totalAmountUsd must be > 0');
    }
    if (!input.allocations.length) {
      throw new BadRequestException('allocations are required');
    }

    const basket: Basket = {
      id: randomUUID(),
      totalAmountUsd: roundHundredths(totalAmountUsd),
      allocations: input.allocations,
      thesis: input.thesis,
      riskLabel: input.riskLabel,
      featureSource: input.featureSource ?? 'basket',
      marketSession: marketSessionForTrade({ kind: 'market' }),
      createdAt: new Date(),
    };

    this.baskets.set(basket);
    return basket;
  }

  async prepareBasketPurchase(input: {
    basketId: string;
    wallet: string;
  }): Promise<PreparedBasketPurchase> {
    assertFinancialExecutionEnabled();
    if (!input.basketId?.trim()) {
      throw new BadRequestException('basketId is required');
    }
    const wallet = assertWallet(input.wallet);
    const basket = this.baskets.get(input.basketId.trim());
    if (basket.allocations.length === 0) {
      throw new BadRequestException('Basket has no allocations');
    }

    const transactions: PreparedTransaction[] = [];
    const legs: BasketLegProgress[] = [];

    // Legs are prepared one after another; a failed leg is reported with
    // its reason and does not stop the others.
    for (const allocation of basket.allocations) {
      const leg = await this.prepareLeg(
        allocation,
        wallet,
        basket.featureSource ?? 'basket',
      );
      if (leg.preparedTransaction) transactions.push(leg.preparedTransaction);
      legs.push(leg);
    }

    if (transactions.length === 0) {
      throw new BadRequestException('No basket legs could be prepared');
    }

    return {
      basketId: basket.id,
      wallet,
      transactions,
      progress: { basketId: basket.id, wallet, legs },
    };
  }

  private async prepareLeg(
    allocation: Basket['allocations'][number],
    wallet: string,
    featureSource: ExecutionFeature,
  ): Promise<BasketLegProgress> {
    try {
      const quote = await this.quotes.getQuote({
        side: 'buy',
        assetId: allocation.assetId,
        ticker: allocation.ticker,
        amountUsd: allocation.amountUsd,
        wallet,
      });
      const { prepared, quote: executed } = await this.swaps.prepareWithQuote(
        { quoteId: quote.id, wallet },
        featureSource,
      );
      return {
        assetId: allocation.assetId,
        ticker: allocation.ticker,
        status: 'awaiting_signature' as const,
        // Show the quote that will actually execute, without its route.
        quote: publicQuote(executed),
        variant: executed.variant,
        preparedTransaction: prepared,
      };
    } catch (err) {
      // Documented fallback: the leg is returned as failed with its reason.
      return {
        assetId: allocation.assetId,
        ticker: allocation.ticker,
        status: 'failed' as const,
        error: err instanceof Error ? err.message : String(err),
        // The user can review the Jupiter alternative for this leg.
        priceMoved: err instanceof PriceMovedError ? err.details : undefined,
      };
    }
  }
}

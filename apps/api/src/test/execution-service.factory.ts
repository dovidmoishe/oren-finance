import { BasketService } from '../execution/basket.service';
import type { BasketCache } from '../execution/basket-cache';
import type { ExecutionRepository } from '../execution/execution.repository';
import { ExecutionService } from '../execution/execution.service';
import type { JupiterTriggerClient } from '../execution/jupiter/jupiter-trigger.client';
import { LimitCancelService } from '../execution/limit-cancel.service';
import type { LimitOrderCache } from '../execution/limit-order-cache';
import { LimitOrderService } from '../execution/limit-order.service';
import type { LimitOrderRepository } from '../execution/limit-order.repository';
import type { OnchainTransactions } from '../execution/onchain-transaction';
import type { QuoteCache } from '../execution/quote-cache';
import { QuoteService } from '../execution/quote.service';
import { SwapExecutionService } from '../execution/swap-execution.service';
import type { SwapRouter } from '../execution/swap-router';
import type { VariantSelector } from '../execution/variant-selector';
import type { IntelligenceService } from '../intelligence/intelligence.service';
import type { PortfolioService } from '../portfolio/portfolio.service';
import type { TokensService } from '../tokens/tokens.service';

/**
 * Wires the real execution services the way ExecutionModule does, from the
 * collaborators a test fakes (network clients, caches, repositories).
 */
export function composeExecutionService(
  router: SwapRouter,
  trigger: JupiterTriggerClient,
  selector: VariantSelector,
  cache: QuoteCache,
  baskets: BasketCache,
  limitOrders: LimitOrderCache,
  limitOrderRepository: LimitOrderRepository,
  repository: ExecutionRepository,
  portfolio: PortfolioService,
  tokens: TokensService,
  intelligence: IntelligenceService,
  onchain: OnchainTransactions,
): ExecutionService {
  const quotes = new QuoteService(router, selector, cache, tokens);
  const swaps = new SwapExecutionService(router, cache, repository);
  return new ExecutionService(
    quotes,
    swaps,
    new BasketService(baskets, intelligence, quotes, swaps),
    new LimitOrderService(
      trigger,
      selector,
      quotes,
      limitOrders,
      limitOrderRepository,
      repository,
      portfolio,
      onchain,
    ),
    new LimitCancelService(
      trigger,
      limitOrders,
      limitOrderRepository,
      repository,
      onchain,
    ),
  );
}

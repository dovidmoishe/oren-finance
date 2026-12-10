import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { BasketAllocation } from '../../types/execution';
import type {
  CreateXCardBasketRequest,
  CreateXCardBasketResponse,
  XCardBasketDropped,
} from '../../types/x-card';
import { TokensNotFoundError } from '../common/errors/provider.errors';
import { formatRaw, rawToUiNumber, uiNumberToRaw } from '../common/amount';
import { SlidingWindowLimiter, tooManyRequests } from '../common/rate-limit';
import { MIN_BASKET_LEG_USD } from '../config/constants';
import type { XCardPickRow } from '../database/schema';
import { ExecutionService } from '../execution/execution.service';
import { TokensService } from '../tokens/tokens.service';
import { keptWeights, planForCard, splitCents } from './x-card.basket-plan';
import { XCardBasketRepository } from './x-card-basket.repository';
import { XCardRepository, type XCardRow } from './x-card.repository';
import { ID_PATTERN } from './x-card.service';

/** The signed-in account building a basket. */
export interface XCardBasketCaller {
  userId: string;
}

/** Baskets one signed-in account can build from cards per hour. Each one quotes no prices. */
export const BASKETS_PER_USER_PER_HOUR = 30;
const HOUR_MS = 60 * 60_000;

/**
 * Builds an unsigned basket proposal from an X card's stocks and stored weights. Anyone
 * signed in can build one from any card. Nothing is signed or sent:
 * the person prepares and signs each leg through `/execution/basket/prepare`.
 */
@Injectable()
export class XCardBasketService {
  private readonly logger = new Logger(XCardBasketService.name);
  private readonly perUser = new SlidingWindowLimiter(
    BASKETS_PER_USER_PER_HOUR,
    HOUR_MS,
  );

  constructor(
    private readonly cards: XCardRepository,
    private readonly baskets: XCardBasketRepository,
    private readonly tokens: TokensService,
    private readonly execution: ExecutionService,
  ) {}

  async create(
    caller: XCardBasketCaller,
    id: string,
    request: CreateXCardBasketRequest,
  ): Promise<CreateXCardBasketResponse> {
    // Same rule as GET :id: a replaced posts card's id answers with the account's current card.
    const card = ID_PATTERN.test(id)
      ? await this.cards.findLive(id)
      : undefined;
    if (!card || !card.picks.length)
      throw new NotFoundException('Card not found');

    const kept = keptPicks(card.picks, request.assetIds);
    const totalCents = Number(uiNumberToRaw(request.amountUsd, 2));
    assertCovers(totalCents, kept.length);

    // Counted only once the request is valid, and before the provider lookups so
    // simultaneous requests can't all get past it. A lookup failure (a provider
    // outage) gives the slot back; a basket refused after the lookups keeps it.
    const retryAfter = this.perUser.hit(caller.userId);
    if (retryAfter) throw tooManyRequests(retryAfter);
    const { tradable, dropped } = await this.splitTradable(kept).catch(
      (error: unknown) => {
        this.perUser.release(caller.userId);
        throw error;
      },
    );
    if (!tradable.length)
      throw new BadRequestException(
        "None of this card's stocks can be traded right now.",
      );
    assertCovers(totalCents, tradable.length);

    const plan = planForCard(card.picks, card.basket);
    const weights = keptWeights(
      plan,
      tradable.map((pick) => pick.assetId),
    );
    const cents = splitCents(
      totalCents,
      weights.map((weight) => weight.weightPercent),
      MIN_BASKET_LEG_USD * 100,
    );
    if (!cents) throw tooSmall(tradable.length);

    const byAsset = new Map(tradable.map((pick) => [pick.assetId, pick]));
    const allocations: BasketAllocation[] = weights.flatMap((weight, index) => {
      const pick = byAsset.get(weight.assetId);
      if (!pick) return [];
      const rationale = weight.reason ?? pick.theme;
      return [
        {
          assetId: pick.assetId,
          ticker: pick.ticker,
          name: pick.name,
          amountUsd: rawToUiNumber(BigInt(cents[index]), 2),
          weightPercent: Math.round((cents[index] * 10_000) / totalCents) / 100,
          ...(rationale ? { rationale } : {}),
        },
      ];
    });

    const basket = this.execution.createBasketFromAllocations({
      totalAmountUsd: rawToUiNumber(BigInt(totalCents), 2),
      allocations,
      thesis: thesis(card, plan.source),
      featureSource: 'x_card',
    });

    // Visitors and the card's maker are treated the same; this is attribution only.
    const ownCard = card.createdBy === caller.userId;
    try {
      await this.baskets.record({
        basketId: basket.id,
        cardId: card.id,
        privyUserId: caller.userId,
        ownCard,
        amountUsd: formatRaw(BigInt(totalCents), 2),
      });
    } catch (error) {
      // Documented fallback: attribution is campaign reporting only, so the person
      // still gets their basket; the missing row is logged.
      this.logger.warn({
        msg: 'X card basket attribution failed',
        error: error instanceof Error ? error.name : 'unknown',
        basketId: basket.id,
        cardId: card.id,
      });
    }

    return { basket, dropped };
  }

  /**
   * Keeps stocks that have a tradable variant, as quoting does. A stock Oren no longer
   * lists counts as not tradable; any other lookup failure is thrown, so a provider
   * outage never quietly shrinks the basket.
   */
  private async splitTradable(picks: XCardPickRow[]) {
    const checks = await Promise.all(
      picks.map(async (pick) => {
        try {
          const stock = await this.tokens.getStock(pick.assetId);
          return stock.variants.some(
            (variant) => variant.tradable && variant.mint,
          );
        } catch (error) {
          if (error instanceof TokensNotFoundError) return false;
          throw error;
        }
      }),
    );
    const tradable = picks.filter((_, index) => checks[index]);
    const dropped: XCardBasketDropped[] = picks
      .filter((_, index) => !checks[index])
      .map(({ assetId, ticker, name }) => ({ assetId, ticker, name }));
    return { tradable, dropped };
  }
}

/** The card's picks the person kept, in card order. Every id must be on the card. */
function keptPicks(
  picks: XCardPickRow[],
  assetIds: readonly string[] | undefined,
): XCardPickRow[] {
  if (assetIds === undefined) return picks;
  const onCard = new Set(picks.map((pick) => pick.assetId));
  if (assetIds.some((assetId) => !onCard.has(assetId)))
    throw new BadRequestException(
      'Only stocks on this card can go in its basket.',
    );
  const keep = new Set(assetIds);
  const kept = picks.filter((pick) => keep.has(pick.assetId));
  if (!kept.length)
    throw new BadRequestException("Keep at least one of the card's stocks.");
  return kept;
}

function assertCovers(totalCents: number, legs: number) {
  if (totalCents < legs * MIN_BASKET_LEG_USD * 100) throw tooSmall(legs);
}

function tooSmall(legs: number) {
  const minimum = legs * MIN_BASKET_LEG_USD;
  return new BadRequestException(
    legs === 1
      ? `Enter at least $${minimum} for this stock.`
      : `Enter at least $${minimum} for these ${legs} stocks.`,
  );
}

/** Describes how the basket was made. Never advice, never a claim about returns. */
function thesis(card: XCardRow, source: 'ai' | 'equal'): string {
  if (card.source === 'interests')
    return `The stocks on an interests card for @${card.xUsername}, split equally.`;
  const owner = `@${card.xUsername}'s X card`;
  return source === 'ai'
    ? `The stocks on ${owner}, split by how much their posts point to each.`
    : `The stocks on ${owner}, split equally.`;
}

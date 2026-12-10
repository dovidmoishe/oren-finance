import {
  BadRequestException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import type { Equity } from '../../types/equity';
import type { XCardBasketPlan } from '../../types/x-card';
import {
  ProviderError,
  TokensNotFoundError,
} from '../common/errors/provider.errors';
import { BasketCache } from '../execution/basket-cache';
import { BasketService } from '../execution/basket.service';
import { ExecutionService } from '../execution/execution.service';
import type { TokensService } from '../tokens/tokens.service';
import {
  BASKETS_PER_USER_PER_HOUR,
  XCardBasketService,
} from './x-card-basket.service';
import type { XCardBasketRepository } from './x-card-basket.repository';
import type { XCardRepository, XCardRow } from './x-card.repository';
import type { XCardCaller } from './x-card.service';

const owner: XCardCaller = {
  userId: 'did:privy:owner',
  xAccount: { subject: '42', username: 'dave', name: 'Dave' },
};
const visitor: XCardCaller = {
  userId: 'did:privy:visitor',
  xAccount: undefined,
};

const aiPlan: XCardBasketPlan = {
  source: 'ai',
  weights: [
    {
      assetId: 'nvda',
      weightPercent: 50,
      reason: 'most of the posts are about late-night coding',
    },
    { assetId: 'sbux', weightPercent: 30 },
    { assetId: 'ttwo', weightPercent: 20 },
  ],
};

function card(overrides: Partial<XCardRow> = {}): XCardRow {
  return {
    id: 'abcdefghijkl',
    serial: 7,
    privyUserId: owner.userId,
    xUserId: '42',
    xUsername: 'dave',
    xName: 'Dave',
    avatarUrl: null,
    label: null,
    picks: [
      {
        assetId: 'nvda',
        ticker: 'NVDA',
        name: 'NVIDIA',
        theme: 'late-night coding',
        posts: 6,
      },
      {
        assetId: 'sbux',
        ticker: 'SBUX',
        name: 'Starbucks',
        theme: 'coffee runs',
        posts: 3,
      },
      { assetId: 'ttwo', ticker: 'TTWO', name: 'Take-Two', posts: 1 },
    ],
    basket: aiPlan,
    postsRead: 30,
    source: 'posts',
    referredBy: null,
    postClicks: 0,
    shareClicks: 0,
    downloads: 0,
    linkCopies: 0,
    createdAt: new Date(),
    deletedAt: null,
    ...overrides,
  };
}

function stock(id: string, tradable = true): Equity {
  return {
    id,
    variants: [{ mint: `${id}-mint`, tradable }],
  } as unknown as Equity; // Only `variants` is read by the tradability check.
}

/** `null` is a card id with no live card (deleted or unknown). */
function setup(row: XCardRow | null = card()) {
  const cards = { findLive: jest.fn().mockResolvedValue(row ?? undefined) };
  const records = { record: jest.fn().mockResolvedValue(undefined) };
  const tokens = {
    getStock: jest.fn((assetId: string) => Promise.resolve(stock(assetId))),
  };
  const cache = new BasketCache();
  // Real basket building and preparing; quoting and swap building are network edges.
  const quotes = {
    getQuote: jest.fn((intent: { assetId: string }) =>
      Promise.resolve({ id: `quote-${intent.assetId}` }),
    ),
  };
  const swaps = {
    prepareWithQuote: jest.fn((input: { quoteId: string; wallet: string }) =>
      Promise.resolve({
        prepared: { executionId: `exec-${input.quoteId}`, ...input },
        quote: { id: input.quoteId },
      }),
    ),
  };
  const execution = new ExecutionService(
    null as never,
    null as never,
    new BasketService(cache, null as never, quotes as never, swaps as never),
    null as never,
    null as never,
  );
  const service = new XCardBasketService(
    cards as unknown as XCardRepository,
    records as unknown as XCardBasketRepository,
    tokens as unknown as TokensService,
    execution,
  );
  return { service, cards, records, tokens, cache, execution, swaps };
}

describe('XCardBasketService', () => {
  it('splits the amount by the stored weights for a visitor', async () => {
    const { service, records, cache } = setup();
    const { basket, dropped } = await service.create(visitor, 'abcdefghijkl', {
      amountUsd: 100,
    });
    expect(dropped).toEqual([]);
    expect(basket.totalAmountUsd).toBe(100);
    expect(basket.featureSource).toBe('x_card');
    expect(basket.thesis).toBe(
      "The stocks on @dave's X card, split by how much their posts point to each.",
    );
    expect(basket.allocations).toEqual([
      {
        assetId: 'nvda',
        ticker: 'NVDA',
        name: 'NVIDIA',
        amountUsd: 50,
        weightPercent: 50,
        rationale: 'most of the posts are about late-night coding',
      },
      {
        assetId: 'sbux',
        ticker: 'SBUX',
        name: 'Starbucks',
        amountUsd: 30,
        weightPercent: 30,
        rationale: 'coffee runs',
      },
      {
        assetId: 'ttwo',
        ticker: 'TTWO',
        name: 'Take-Two',
        amountUsd: 20,
        weightPercent: 20,
      },
    ]);
    // Held for `/execution/basket/prepare`, like any basket.
    expect(cache.get(basket.id)).toBe(basket);
    expect(records.record).toHaveBeenCalledWith({
      basketId: basket.id,
      cardId: 'abcdefghijkl',
      privyUserId: visitor.userId,
      ownCard: false,
      amountUsd: '100',
    });
  });

  it('prepares the basket legs as x_card trades for attribution', async () => {
    const { service, execution, swaps } = setup();
    const { basket } = await service.create(visitor, 'abcdefghijkl', {
      amountUsd: 30,
    });
    const wallet = '11111111111111111111111111111111';
    const prepared = await execution.prepareBasketPurchase({
      basketId: basket.id,
      wallet,
    });
    expect(prepared.transactions).toHaveLength(3);
    expect(swaps.prepareWithQuote).toHaveBeenCalledTimes(3);
    for (const call of swaps.prepareWithQuote.mock.calls as unknown[][])
      expect(call[1]).toBe('x_card');
  });

  it('records the owner building from their own card', async () => {
    const { service, records } = setup();
    await service.create(owner, 'abcdefghijkl', { amountUsd: 12.34 });
    expect(records.record).toHaveBeenCalledWith(
      expect.objectContaining({ ownCard: true, amountUsd: '12.34' }),
    );
    // The linked X account owns the card even from another Oren account.
    await service.create(
      { userId: 'did:privy:other', xAccount: owner.xAccount },
      'abcdefghijkl',
      { amountUsd: 10 },
    );
    expect(records.record).toHaveBeenLastCalledWith(
      expect.objectContaining({ ownCard: true }),
    );
  });

  it('splits whole cents that add up to the amount', async () => {
    const { service } = setup();
    const { basket } = await service.create(visitor, 'abcdefghijkl', {
      amountUsd: 10.01,
    });
    const cents = basket.allocations.map((leg) =>
      Math.round(leg.amountUsd * 100),
    );
    expect(cents.reduce((a, b) => a + b, 0)).toBe(1001);
    expect(basket.totalAmountUsd).toBe(10.01);
  });

  it('renormalises the weights over the stocks the person keeps', async () => {
    const { service } = setup();
    const { basket } = await service.create(visitor, 'abcdefghijkl', {
      amountUsd: 40,
      assetIds: ['ttwo', 'sbux'],
    });
    expect(
      basket.allocations.map(({ ticker, amountUsd }) => [ticker, amountUsd]),
    ).toEqual([
      ['SBUX', 24],
      ['TTWO', 16],
    ]);
  });

  it('rejects stocks that are not on the card, and an empty selection', async () => {
    const { service, records } = setup();
    await expect(
      service.create(visitor, 'abcdefghijkl', {
        amountUsd: 50,
        assetIds: ['nvda', 'aapl'],
      }),
    ).rejects.toThrow(
      new BadRequestException('Only stocks on this card can go in its basket.'),
    );
    await expect(
      service.create(visitor, 'abcdefghijkl', { amountUsd: 50, assetIds: [] }),
    ).rejects.toThrow("Keep at least one of the card's stocks.");
    expect(records.record).not.toHaveBeenCalled();
  });

  it('rejects an amount too small for the kept stocks', async () => {
    const { service, tokens } = setup();
    await expect(
      service.create(visitor, 'abcdefghijkl', { amountUsd: 2.99 }),
    ).rejects.toThrow(
      new BadRequestException('Enter at least $3 for these 3 stocks.'),
    );
    // Checked before any provider lookup.
    expect(tokens.getStock).not.toHaveBeenCalled();
    await expect(
      service.create(visitor, 'abcdefghijkl', { amountUsd: 3 }),
    ).resolves.toBeDefined();
  });

  it('drops stocks that cannot be traded now and says which', async () => {
    const { service, tokens } = setup();
    tokens.getStock.mockImplementation((assetId: string) =>
      assetId === 'sbux'
        ? Promise.resolve(stock(assetId, false))
        : assetId === 'ttwo'
          ? Promise.reject(new TokensNotFoundError())
          : Promise.resolve(stock(assetId)),
    );
    const { basket, dropped } = await service.create(visitor, 'abcdefghijkl', {
      amountUsd: 25,
    });
    expect(dropped).toEqual([
      { assetId: 'sbux', ticker: 'SBUX', name: 'Starbucks' },
      { assetId: 'ttwo', ticker: 'TTWO', name: 'Take-Two' },
    ]);
    expect(basket.allocations).toEqual([
      expect.objectContaining({
        assetId: 'nvda',
        amountUsd: 25,
        weightPercent: 100,
      }),
    ]);
    expect(basket.totalAmountUsd).toBe(25);
  });

  it('refuses when nothing on the card can be traded', async () => {
    const { service, tokens, records } = setup();
    tokens.getStock.mockImplementation((assetId: string) =>
      Promise.resolve(stock(assetId, false)),
    );
    await expect(
      service.create(visitor, 'abcdefghijkl', { amountUsd: 25 }),
    ).rejects.toThrow("None of this card's stocks can be traded right now.");
    expect(records.record).not.toHaveBeenCalled();
  });

  it('checks the minimum again after dropping stocks', async () => {
    const { service, tokens } = setup();
    tokens.getStock.mockImplementation((assetId: string) =>
      Promise.resolve(stock(assetId, assetId !== 'nvda')),
    );
    // $3 covers three legs; two tradable legs need $2 and still fit.
    const { basket } = await service.create(visitor, 'abcdefghijkl', {
      amountUsd: 3,
    });
    expect(basket.allocations.map((leg) => leg.ticker)).toEqual([
      'SBUX',
      'TTWO',
    ]);
    expect(basket.allocations.every((leg) => leg.amountUsd >= 1)).toBe(true);
  });

  it('does not treat a provider outage as untradable', async () => {
    const { service, tokens } = setup();
    tokens.getStock.mockRejectedValue(
      new ProviderError('Tokens unavailable', 'TOKENS_UNAVAILABLE', 503),
    );
    await expect(
      service.create(visitor, 'abcdefghijkl', { amountUsd: 25 }),
    ).rejects.toBeInstanceOf(ProviderError);
  });

  it('answers 404 for a deleted, unknown or malformed card', async () => {
    const { service, cards } = setup(null);
    await expect(
      service.create(visitor, 'abcdefghijkl', { amountUsd: 25 }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.create(visitor, '../me', { amountUsd: 25 }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(cards.findLive).toHaveBeenCalledTimes(1);
  });

  it('builds from the current card when given a replaced card id', async () => {
    const { service, cards, records } = setup(card({ id: 'currentcard1' }));
    await service.create(visitor, 'replacedcard', { amountUsd: 25 });
    expect(cards.findLive).toHaveBeenCalledWith('replacedcard');
    expect(records.record).toHaveBeenCalledWith(
      expect.objectContaining({ cardId: 'currentcard1' }),
    );
  });

  it('splits equally when the card has no stored plan (model failed or older card)', async () => {
    const { service } = setup(card({ basket: null }));
    const { basket } = await service.create(visitor, 'abcdefghijkl', {
      amountUsd: 100,
    });
    expect(basket.allocations.map((leg) => leg.amountUsd)).toEqual([
      34, 33, 33,
    ]);
    expect(basket.thesis).toBe("The stocks on @dave's X card, split equally.");
  });

  it('describes an interests card without return or advice wording', async () => {
    const { service } = setup(
      card({ source: 'interests', basket: { ...aiPlan, source: 'equal' } }),
    );
    const { basket } = await service.create(visitor, 'abcdefghijkl', {
      amountUsd: 30,
    });
    expect(basket.thesis).toBe(
      "The stocks on @dave's X card, from the interests they picked, split equally.",
    );
    const copy = [
      basket.thesis,
      ...basket.allocations.map((leg) => leg.rationale),
    ]
      .join(' ')
      .toLowerCase();
    expect(copy).not.toMatch(/\b(buy|should|return|profit|gain)/);
  });

  it('still returns the basket when attribution cannot be saved', async () => {
    const { service, records } = setup();
    records.record.mockRejectedValue(new Error('db down'));
    await expect(
      service.create(visitor, 'abcdefghijkl', { amountUsd: 25 }),
    ).resolves.toMatchObject({ dropped: [] });
  });

  it('limits baskets per account per hour', async () => {
    const { service } = setup();
    for (let i = 0; i < BASKETS_PER_USER_PER_HOUR; i += 1)
      await service.create(visitor, 'abcdefghijkl', { amountUsd: 3 });
    const limited = service.create(visitor, 'abcdefghijkl', { amountUsd: 3 });
    await expect(limited).rejects.toBeInstanceOf(HttpException);
    await expect(limited).rejects.toMatchObject({ status: 429 });
    await expect(
      service.create(owner, 'abcdefghijkl', { amountUsd: 3 }),
    ).resolves.toBeDefined();
  });

  it('does not count a request refused before the lookups, or a provider outage', async () => {
    const { service, tokens } = setup();
    for (let i = 0; i < BASKETS_PER_USER_PER_HOUR; i += 1) {
      await expect(
        service.create(visitor, 'abcdefghijkl', { amountUsd: 0.5 }),
      ).rejects.toMatchObject({ status: 400 });
      tokens.getStock.mockRejectedValueOnce(
        new ProviderError('Tokens unavailable', 'TOKENS_UNAVAILABLE', 503),
      );
      await expect(
        service.create(visitor, 'abcdefghijkl', { amountUsd: 25 }),
      ).rejects.toBeInstanceOf(ProviderError);
    }
    await expect(
      service.create(visitor, 'abcdefghijkl', { amountUsd: 25 }),
    ).resolves.toBeDefined();
  });

  it('counts a basket refused after the lookups, so it cannot be hammered', async () => {
    const { service, tokens } = setup();
    tokens.getStock.mockRejectedValue(new TokensNotFoundError('gone'));
    for (let i = 0; i < BASKETS_PER_USER_PER_HOUR; i += 1)
      await expect(
        service.create(visitor, 'abcdefghijkl', { amountUsd: 25 }),
      ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.create(visitor, 'abcdefghijkl', { amountUsd: 25 }),
    ).rejects.toMatchObject({ status: 429 });
  });
});

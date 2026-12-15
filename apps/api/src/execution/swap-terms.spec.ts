import type { Quote } from '../../types/quote';
import { USDC_MINT } from '../config/constants';
import { minimumOutputAmount, publicQuote } from './swap-terms';

function quote(overrides: Partial<Quote> = {}): Quote {
  const now = new Date();
  return {
    id: 'quote',
    side: 'buy',
    assetId: 'aapl',
    ticker: 'AAPL',
    variant: {
      mint: 'stock',
      symbol: 'AAPLx',
      name: 'Apple',
      tradable: true,
      decimals: 8,
    },
    inputMint: USDC_MINT,
    outputMint: 'stock',
    inputSymbol: 'USDC',
    outputSymbol: 'AAPLx',
    inputAmount: 10,
    outputAmount: 0.05,
    estimatedPriceUsd: 200,
    amountUsd: 10,
    priceImpactPercent: 0,
    slippageBps: 50,
    provider: 'jupiter',
    routePayload: {
      inAmount: '10000000',
      outAmount: '5000000',
      otherAmountThreshold: '4975001',
      slippageBps: 50,
      swapMode: 'ExactIn',
    },
    quotedAt: now,
    expiresAt: new Date(now.getTime() + 30_000),
    ...overrides,
  };
}

describe('minimum received on public quotes', () => {
  it('uses Jupiter otherAmountThreshold exactly, without a platform fee', () => {
    const view = publicQuote(quote());
    expect(view.minimumOutputAmount).toBe(0.04975001);
    expect(view).not.toHaveProperty('routePayload');
  });

  it('falls back to outAmount less slippage, floored in raw units', () => {
    const view = publicQuote(
      quote({
        routePayload: {
          inAmount: '10000000',
          outAmount: '333',
          slippageBps: 50,
        },
      }),
    );
    // 333 * 9950 / 10000 = 331.335 -> 331 raw units.
    expect(view.minimumOutputAmount).toBe(0.00000331);
  });

  it('uses the route slippage on Titan routes with their own decimals', () => {
    const view = publicQuote(
      quote({
        provider: 'titan:Titan-DART',
        routePayload: {
          kind: 'titan',
          inAmountRaw: '10000000',
          outAmountRaw: '1000000',
          outputDecimals: 6,
          route: { slippageBps: 100 },
        },
      }),
    );
    expect(view.minimumOutputAmount).toBe(0.99);
  });

  it('prices a sell to USDC with USDC decimals', () => {
    expect(
      minimumOutputAmount(
        quote({
          side: 'sell',
          inputMint: 'stock',
          outputMint: USDC_MINT,
          routePayload: {
            outAmount: '9950000',
            otherAmountThreshold: '9900250',
          },
        }),
      ),
    ).toBe(9.90025);
  });

  it('omits the field rather than guessing when amounts or decimals are unknown', () => {
    expect(publicQuote(quote({ routePayload: undefined }))).not.toHaveProperty(
      'minimumOutputAmount',
    );
    expect(
      publicQuote(
        quote({
          variant: { mint: 'stock', symbol: 'X', name: 'X', tradable: true },
        }),
      ),
    ).not.toHaveProperty('minimumOutputAmount');
  });

  it('never passes through a client- or router-supplied minimum', () => {
    const view = publicQuote(quote({ minimumOutputAmount: 123 }));
    expect(view.minimumOutputAmount).toBe(0.04975001);
  });
});

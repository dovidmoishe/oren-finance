import { asRawAmount } from '../common/amount';
import { USDC_MINT } from '../config/constants';
import { assertWithinCap, parsePayoutQuote, payoutCap } from './payout-quote';
import {
  MissingReferencePriceError,
  PayoutQuoteAboveCapError,
  PayoutQuoteUnavailableError,
} from './payout.errors';

describe('payout quote sanity cap', () => {
  it('allows $5 at the reference price plus the premium, exactly', () => {
    // $250 a share, 8 decimals: $5 is 0.02 shares = 2,000,000 base units; +25%.
    expect(payoutCap('250', 8, 2500)).toBe(2_500_000n);
    expect(payoutCap('250.00000000', 8, 2500)).toBe(2_500_000n);
    // A cheap stock with few decimals floors rather than rounding up.
    expect(payoutCap('3', 0, 0)).toBe(1n);
  });

  it('refuses a quote that pays more than the cap', () => {
    const cap = payoutCap('250', 8, 2500);
    expect(() =>
      assertWithinCap(asRawAmount(2_500_000n), cap, 'm'),
    ).not.toThrow();
    expect(() => assertWithinCap(asRawAmount(2_500_001n), cap, 'm')).toThrow(
      PayoutQuoteAboveCapError,
    );
  });

  it('refuses to price a payout without a reference fill', () => {
    expect(() => payoutCap(null, 8, 2500)).toThrow(MissingReferencePriceError);
    expect(() => payoutCap('0', 8, 2500)).toThrow(MissingReferencePriceError);
  });

  it('accepts only a routed $5 USDC quote into the award mint', () => {
    const quote = {
      inputMint: USDC_MINT,
      outputMint: 'stock',
      inAmount: '5000000',
      contextSlot: 10,
      routePlan: [{}],
      outAmount: '123',
    };
    expect(parsePayoutQuote(quote, 'stock')).toEqual({
      amount: 123n,
      contextSlot: 10,
    });
    for (const bad of [
      { ...quote, outputMint: 'other' },
      { ...quote, inAmount: '6000000' },
      { ...quote, routePlan: [] },
      { ...quote, outAmount: '0' },
    ])
      expect(() => parsePayoutQuote(bad, 'stock')).toThrow(
        PayoutQuoteUnavailableError,
      );
  });
});

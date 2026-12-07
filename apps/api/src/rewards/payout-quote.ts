import { z } from 'zod';
import { parseUiAmount, type RawAmount, asRawAmount } from '../common/amount';
import { USDC_MINT } from '../config/constants';
import {
  MissingReferencePriceError,
  PayoutQuoteAboveCapError,
  PayoutQuoteUnavailableError,
  StalePayoutQuoteError,
} from './payout.errors';

/** Each award is the stock a $5 USDC purchase would buy. */
export const PAYOUT_USDC_RAW = 5_000_000n;
const USDC_DECIMALS = 6;
/** Fill prices are numeric(28,8). */
const PRICE_DECIMALS = 8;
/** The quote's context slot may trail the confirmed tip by at most this much. */
export const MAX_QUOTE_SLOT_DRIFT = 100;

export interface PayoutQuote {
  amount: RawAmount;
  contextSlot: number;
}

/** Accepts only a routed quote for exactly $5 USDC into `mint`. */
export function parsePayoutQuote(raw: unknown, mint: string): PayoutQuote {
  const parsed = z
    .object({
      inputMint: z.literal(USDC_MINT),
      outputMint: z.literal(mint),
      inAmount: z.literal(PAYOUT_USDC_RAW.toString()),
      contextSlot: z.number().int().positive(),
      routePlan: z.array(z.unknown()).nonempty(),
      outAmount: z.string().regex(/^[1-9]\d{0,19}$/),
    })
    .safeParse(raw);
  if (!parsed.success)
    throw new PayoutQuoteUnavailableError(
      `Quote for ${mint} did not match the $5 payout request`,
    );
  return {
    amount: asRawAmount(parsed.data.outAmount),
    contextSlot: parsed.data.contextSlot,
  };
}

export function assertFreshQuoteSlot(contextSlot: number, tipSlot: number) {
  if (Math.abs(tipSlot - contextSlot) > MAX_QUOTE_SLOT_DRIFT)
    throw new StalePayoutQuoteError(
      `Quote slot ${contextSlot} is too far from ${tipSlot}`,
    );
}

/**
 * The most base units a $5 payout may send: $5 at the reference price plus
 * `premiumBps`. The reference is the median recent Oren fill price, so a
 * broken or manipulated route cannot drain the treasury.
 */
export function payoutCap(
  referencePriceUsd: string | null,
  decimals: number,
  premiumBps: number,
): RawAmount {
  if (!referencePriceUsd)
    throw new MissingReferencePriceError('No recent fill price for the stock');
  const price = parseUiAmount(referencePriceUsd, PRICE_DECIMALS);
  if (price === 0n)
    throw new MissingReferencePriceError('Reference fill price is zero');
  // tokens = usd / price, all scaled to base units; floor keeps the cap conservative.
  const numerator =
    PAYOUT_USDC_RAW *
    10n ** BigInt(decimals + PRICE_DECIMALS - USDC_DECIMALS) *
    BigInt(10_000 + premiumBps);
  return asRawAmount(numerator / (price * 10_000n));
}

export function assertWithinCap(
  amount: RawAmount,
  cap: RawAmount,
  mint: string,
) {
  if (amount > cap)
    throw new PayoutQuoteAboveCapError(
      `Quote for ${mint} pays ${amount} base units; the cap is ${cap}`,
    );
}

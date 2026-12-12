import { PAPER_MODEL, type PaperQuoteTerms } from '../../../types/paper';
import { netOutput } from '../strategy';
import {
  InsufficientPaperCashError,
  PaperOrderTooSmallError,
} from './paper-order.errors';

export interface PaperOrderFill {
  /** USDC spent on a buy, or tokens sold on a sell. */
  inputRaw: bigint;
  /** Tokens received on a buy, or USDC received before the fee on a sell. */
  outputRaw: bigint;
  feeUsdcRaw: bigint;
  /** Change to the account's cash: negative for a buy. */
  cashDeltaRaw: bigint;
}

const FEE = BigInt(PAPER_MODEL.fixedCostUsdcRaw);

/**
 * A paper buy at a live quote, under the paper cost model: the route's
 * expected output less the cost allowance, plus the fixed fee in cash.
 */
export function buyFill(
  terms: Pick<PaperQuoteTerms, 'input' | 'quotedOutput'>,
  cashRaw: bigint,
): PaperOrderFill {
  const input = BigInt(terms.input);
  if (input + FEE > cashRaw) throw new InsufficientPaperCashError();
  const output = netOutput(terms);
  if (output <= 0n) throw new PaperOrderTooSmallError();
  return {
    inputRaw: input,
    outputRaw: output,
    feeUsdcRaw: FEE,
    cashDeltaRaw: -(input + FEE),
  };
}

/**
 * A paper sell at a live quote: the net USDC less the fixed fee goes to cash.
 * A partial sell must clear the fee. Selling a whole holding worth less than
 * the fee closes it out, with the fee capped at what it fetched, so a small
 * leftover can always be cleared.
 */
export function sellFill(
  terms: Pick<PaperQuoteTerms, 'input' | 'quotedOutput'>,
  closesOut = false,
): PaperOrderFill {
  const output = netOutput(terms);
  if (output <= FEE && !closesOut) throw new PaperOrderTooSmallError();
  const fee = output < FEE ? output : FEE;
  return {
    inputRaw: BigInt(terms.input),
    outputRaw: output,
    feeUsdcRaw: fee,
    cashDeltaRaw: output - fee,
  };
}

/** What selling the whole holding would add to cash now: never below zero. */
export function holdingValue(
  terms: Pick<PaperQuoteTerms, 'input' | 'quotedOutput'>,
): bigint {
  const net = netOutput(terms) - FEE;
  return net > 0n ? net : 0n;
}

/** Tokens to sell for a percent (1 to 100) of a holding, rounded down. */
export function sellQuantity(holdingRaw: bigint, percent: number): bigint {
  if (!Number.isInteger(percent) || percent < 1 || percent > 100)
    throw new RangeError('percent must be a whole number from 1 to 100');
  const sold =
    percent === 100 ? holdingRaw : (holdingRaw * BigInt(percent)) / 100n;
  // A small percent of a small holding rounds to nothing; refuse before quoting.
  if (sold <= 0n) throw new PaperOrderTooSmallError();
  return sold;
}

/** A holding's cost basis after selling part of it, in proportion. */
export function remainingCost(
  costRaw: bigint,
  quantityRaw: bigint,
  soldRaw: bigint,
): bigint {
  return soldRaw >= quantityRaw
    ? 0n
    : costRaw - (costRaw * soldRaw) / quantityRaw;
}

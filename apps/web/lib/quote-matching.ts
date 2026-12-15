import type { QuoteResponse, TradeIntent, TradeSide } from "@/types";
import { USDC_DECIMALS } from "./constants";

/**
 * Exact base units of a display amount (1.5 USDC → 1500000n), or undefined
 * when the value is not a finite, non-negative number. Uses the decimal string
 * rather than multiplying a float, so equal amounts always give equal units.
 */
export function toBaseUnits(value: number | undefined, decimals: number): bigint | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  const fixed = value.toFixed(decimals);
  if (!/^\d+(\.\d+)?$/.test(fixed)) return undefined;
  return BigInt(fixed.replace(".", ""));
}

/** True when both amounts are known and equal in the token's base units. */
export function sameAmount(left: number | undefined, right: number | undefined, decimals: number) {
  const a = toBaseUnits(left, decimals);
  return a !== undefined && a === toBaseUnits(right, decimals);
}

function stockDecimals(quote: Pick<QuoteResponse, "variant">) {
  return quote.variant.decimals ?? USDC_DECIMALS;
}

export interface TicketInput {
  assetId: string;
  side: TradeSide;
  /** USD to spend on a buy, shares to sell on a sell. */
  amount: number;
}

/**
 * Whether `quote` answers what the ticket currently asks for. The amount is
 * compared with the request that produced the quote (`intent`), which carries
 * the exact number the ticket sent; without it, the quote's own echo is used.
 */
export function quoteMatchesTicket(
  quote: QuoteResponse | undefined,
  intent: TradeIntent | undefined,
  ticket: TicketInput,
): quote is QuoteResponse {
  if (!quote || quote.assetId !== ticket.assetId || quote.side !== ticket.side) return false;
  const fromIntent = intent && intent.side === quote.side && (intent.assetId ?? quote.assetId) === quote.assetId;
  if (ticket.side === "buy") {
    return sameAmount(fromIntent ? intent.amountUsd : quote.amountUsd, ticket.amount, USDC_DECIMALS);
  }
  return sameAmount(fromIntent ? intent.amount : quote.inputAmount, ticket.amount, stockDecimals(quote));
}

/** The browser-review request an agent prepared (see `AgentTradeIntent`). */
export interface AgentIntentTerms {
  assetId: string;
  side: TradeSide;
  stockMint?: string;
  amountUsd?: number;
  amountShares?: number;
  slippageBps: number;
}

/**
 * Whether a fresh quote is exactly the trade the agent asked the user to
 * review: same stock, side and mint, USDC on the cash leg, the same amount in
 * base units, and no more slippage than the request allowed.
 */
export function quoteMatchesAgentIntent(quote: QuoteResponse, intent: AgentIntentTerms, usdcMint: string) {
  if (quote.side !== intent.side || quote.assetId !== intent.assetId) return false;
  if (intent.stockMint && quote.variant.mint !== intent.stockMint) return false;
  if (quote.slippageBps > intent.slippageBps) return false;
  if (intent.side === "buy") {
    return quote.inputMint === usdcMint && sameAmount(quote.amountUsd, intent.amountUsd, USDC_DECIMALS);
  }
  return quote.outputMint === usdcMint && sameAmount(quote.inputAmount, intent.amountShares, stockDecimals(quote));
}

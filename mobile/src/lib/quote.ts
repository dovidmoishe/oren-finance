import type { QuoteResponse, TradeIntent } from '@/types'

/**
 * The trade a quote was for, to ask the API for a fresh quote of the same trade:
 * a buy by its dollar amount, a sell by its token amount, on the same token and slippage.
 */
export function intentFromQuote(quote: QuoteResponse): TradeIntent {
  const buy = quote.side === 'buy'
  return {
    side: quote.side,
    assetId: quote.assetId,
    ticker: quote.ticker,
    ...(buy ? { amountUsd: quote.amountUsd } : { amount: quote.inputAmount }),
    preferredMint: buy ? quote.outputMint : quote.inputMint,
    slippageBps: quote.slippageBps,
  }
}

/** Whole seconds until the quote expires; 0 once it has. */
export function secondsLeft(quote: QuoteResponse, now = Date.now()) {
  return Math.max(0, Math.ceil((Date.parse(quote.expiresAt) - now) / 1000))
}

/** Circle's USDC mint on Solana mainnet, the cash leg of every Oren trade. */
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDC_DECIMALS = 6;

/**
 * Slippage the trade ticket asks for on market quotes, in basis points. The
 * server may tighten it; the quote it returns carries the slippage it applied.
 */
export const MARKET_QUOTE_SLIPPAGE_BPS = 50;

/** Limit orders fill at the limit price, so they request no slippage. */
export const LIMIT_ORDER_SLIPPAGE_BPS = 0;

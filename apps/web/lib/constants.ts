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

/**
 * The vault program rejects an unlock time more than ten years away
 * (`MAX_LOCK_SECONDS`, counted as 366-day years). Ten calendar years always
 * fits inside that, so the lock form caps its date at this many years.
 */
export const MAX_VAULT_LOCK_YEARS = 10;

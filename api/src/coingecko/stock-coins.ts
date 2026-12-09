import { USDC_MINT } from '../config/constants';
import type { TokenizedEquity } from '../../types';
import type { CoinGeckoClient } from './coingecko.client';

/** How many of a stock's tokens are tried against CoinGecko's contract lookup. */
export const MAX_STOCK_MINTS = 4;
/** CoinGecko ids of xStocks, such as `nvidia-xstock`. */
const XSTOCK = /-xstock$/;

/**
 * The CoinGecko coin for a stock. Its tokens are looked up by mint, `preferred`
 * first and then the others by liquidity. An xStock is preferred when CoinGecko
 * lists one: it tracks one share per token and has the longest daily history.
 * Otherwise the first coin found, or null when CoinGecko lists none.
 */
export async function coinForStock(
  coingecko: Pick<CoinGeckoClient, 'coinIdByContract'>,
  variants: TokenizedEquity[],
  preferred?: string,
): Promise<{ id: string; mint: string } | null> {
  const others = variants
    .filter(
      (v) =>
        v.tradable && v.mint && v.mint !== USDC_MINT && v.mint !== preferred,
    )
    .sort((a, b) => (b.liquidity ?? 0) - (a.liquidity ?? 0))
    .map((v) => v.mint);
  const mints = (preferred ? [preferred, ...others] : others).slice(
    0,
    MAX_STOCK_MINTS,
  );
  let first: { id: string; mint: string } | null = null;
  for (const mint of mints) {
    const id = await coingecko.coinIdByContract('solana', mint);
    if (!id) continue;
    if (XSTOCK.test(id)) return { id, mint };
    first ??= { id, mint };
  }
  return first;
}

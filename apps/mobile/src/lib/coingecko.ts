/** CoinGecko's attribution guide asks for one of its phrasings, linked to coingecko.com, next to the data. */
export const COINGECKO_ATTRIBUTION_URL = 'https://www.coingecko.com?utm_source=oren&utm_medium=referral'

export type MarketDataCredit =
  { kind: 'coingecko'; lead: string; name: string; url: string } | { kind: 'plain'; text: string }

/** Credit line for a stock's market data; only CoinGecko data gets the linked attribution. */
export function marketDataCredit(source?: string): MarketDataCredit {
  if (source && /demo/i.test(source)) return { kind: 'plain', text: 'Demo data' }
  if (source && !/coingecko/i.test(source)) return { kind: 'plain', text: `Data from ${source}` }
  return { kind: 'coingecko', lead: 'Price data by ', name: 'CoinGecko', url: COINGECKO_ATTRIBUTION_URL }
}

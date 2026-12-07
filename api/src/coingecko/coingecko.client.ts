import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { isNyseTradingDay } from '../paper/market-data';

const DAY = 86_400_000;
/** CoinGecko's daily points sit on 00:00 UTC; allow a little clock skew. */
const MIDNIGHT_SLACK = 60_000;

/**
 * CoinGecko coins that stand in for ETFs Tokens has no stock-market feed for.
 * xStocks trade around the clock and track the ETF one share per token; their
 * 00:00 UTC price is a few hours after the New York close. Explicit, so a new
 * ticker is a reviewed choice, never a fuzzy search.
 */
export const COINGECKO_ETF_COINS: Readonly<Record<string, string>> = {
  QQQ: 'nasdaq-xstock',
  SPY: 'sp500-xstock',
  TQQQ: 'tqqq-xstock',
  VTI: 'vanguard-xstock',
  GLD: 'gold-xstock',
};

export class CoinGeckoUnavailableError extends Error {}

export interface SessionClose {
  /** 00:00 UTC of the New York trading day the close belongs to. */
  session: number;
  close: number;
}

/**
 * Daily closes per NYSE session from CoinGecko's 00:00 UTC prices: the point
 * at 00:00 UTC on day D+1 closes session D. Weekend and holiday points, and
 * the live "now" point, are dropped. Oldest first.
 */
export function sessionCloses(prices: [number, number][]): SessionClose[] {
  const bySession = new Map<number, number>();
  for (const [at, price] of prices) {
    if (!Number.isFinite(price) || price <= 0) continue;
    const offset = at % DAY;
    if (offset > MIDNIGHT_SLACK && offset < DAY - MIDNIGHT_SLACK) continue;
    const midnight = Math.round(at / DAY) * DAY;
    const session = midnight - DAY;
    if (isNyseTradingDay(session)) bySession.set(session, price);
  }
  return [...bySession]
    .sort(([a], [b]) => a - b)
    .map(([session, close]) => ({ session, close }));
}

@Injectable()
export class CoinGeckoClient {
  private readonly baseUrl: string;
  private readonly apiKey?: string;

  constructor(@Inject(APP_ENV) env: AppEnv) {
    this.baseUrl = env.COINGECKO_BASE_URL;
    this.apiKey = env.COINGECKO_API_KEY;
  }

  get configured(): boolean {
    return !!this.apiKey;
  }

  /** USD prices for `coinId` between two instants; daily points for spans over 90 days. */
  async priceRange(
    coinId: string,
    from: Date,
    to: Date,
  ): Promise<[number, number][]> {
    if (!this.apiKey)
      throw new CoinGeckoUnavailableError('COINGECKO_API_KEY is not set');
    const url = new URL(
      `${this.baseUrl}/coins/${encodeURIComponent(coinId)}/market_chart/range`,
    );
    url.searchParams.set('vs_currency', 'usd');
    url.searchParams.set('from', String(Math.floor(+from / 1000)));
    url.searchParams.set('to', String(Math.floor(+to / 1000)));
    const header = this.baseUrl.includes('pro-api')
      ? 'x-cg-pro-api-key'
      : 'x-cg-demo-api-key';
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { accept: 'application/json', [header]: this.apiKey },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new CoinGeckoUnavailableError('CoinGecko did not respond');
    }
    if (!res.ok)
      throw new CoinGeckoUnavailableError(`CoinGecko returned ${res.status}`);
    const body = (await res.json()) as { prices?: unknown };
    if (!Array.isArray(body.prices))
      throw new CoinGeckoUnavailableError('CoinGecko returned no prices');
    return body.prices.filter(
      (p): p is [number, number] =>
        Array.isArray(p) &&
        typeof p[0] === 'number' &&
        typeof p[1] === 'number',
    );
  }
}

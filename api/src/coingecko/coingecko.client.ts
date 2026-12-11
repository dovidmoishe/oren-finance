import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { isNyseTradingDay } from '../paper/market-data';

const DAY = 86_400_000;
/** CoinGecko's daily points sit on 00:00 UTC; allow a little clock skew. */
const MIDNIGHT_SLACK = 60_000;
/** How long a contract with no CoinGecko coin stays cached as missing. */
const MISS_TTL = 3_600_000;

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

/** One coin's live USD market data from `/simple/price`. */
export interface CoinMarketQuote {
  priceUsd: number;
  change24hPct?: number;
  volume24hUsd?: number;
  marketCapUsd?: number;
  updatedAt?: Date;
}

/**
 * A Solana token's holders from CoinGecko's onchain Token Info (beta). The
 * distribution is each rank band's share of total supply, exchanges, pools
 * and the issuer included, so a high top-10 share is often custody.
 */
export interface TokenHolderInfo {
  count: number;
  top10Pct?: number;
  rank11to20Pct?: number;
  rank21to40Pct?: number;
  restPct?: number;
  updatedAt?: Date;
}

function decimal(value: unknown): number | undefined {
  const n = typeof value === 'string' ? Number(value) : value;
  return finite(n);
}

/** `holders` from a Token Info body, or null when CoinGecko has no count. */
export function parseTokenHolders(body: unknown): TokenHolderInfo | null {
  const holders = (
    body as { data?: { attributes?: { holders?: unknown } } } | null
  )?.data?.attributes?.holders;
  if (!holders || typeof holders !== 'object') return null;
  const h = holders as Record<string, unknown>;
  const count = finite(h.count);
  if (count === undefined || count < 0 || !Number.isInteger(count)) return null;
  const dist = (h.distribution_percentage ?? {}) as Record<string, unknown>;
  const updated =
    typeof h.last_updated === 'string' ? new Date(h.last_updated) : undefined;
  return {
    count,
    top10Pct: decimal(dist.top_10),
    rank11to20Pct: decimal(dist['11_20']),
    rank21to40Pct: decimal(dist['21_40']),
    restPct: decimal(dist.rest),
    updatedAt: updated && !Number.isNaN(+updated) ? updated : undefined,
  };
}

/** `[ms, holderCount]` points from a Holders Chart body, oldest first. */
export function parseHoldersChart(body: unknown): [number, number][] {
  const list = (
    body as {
      data?: { attributes?: { token_holders_list?: unknown } };
    } | null
  )?.data?.attributes?.token_holders_list;
  if (!Array.isArray(list)) return [];
  const points: [number, number][] = [];
  for (const point of list) {
    if (!Array.isArray(point)) continue;
    const at =
      typeof point[0] === 'string' ? Date.parse(point[0]) : finite(point[0]);
    const count = finite(point[1]);
    if (at === undefined || !Number.isFinite(at) || count === undefined)
      continue;
    if (count < 0 || !Number.isInteger(count)) continue;
    // Seconds or milliseconds: anything before 2001 in ms is a seconds value.
    points.push([at < 1e12 ? at * 1000 : at, count]);
  }
  return points.sort((a, b) => a[0] - b[0]);
}

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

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
  private readonly contractIds = new Map<
    string,
    { id: string | null; until: number }
  >();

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
    const body = await this.get<{ prices?: unknown }>(
      `/coins/${encodeURIComponent(coinId)}/market_chart/range`,
      {
        vs_currency: 'usd',
        from: String(Math.floor(+from / 1000)),
        to: String(Math.floor(+to / 1000)),
      },
    );
    if (!body || !Array.isArray(body.prices))
      throw new CoinGeckoUnavailableError('CoinGecko returned no prices');
    return body.prices.filter(
      (p): p is [number, number] =>
        Array.isArray(p) &&
        typeof p[0] === 'number' &&
        typeof p[1] === 'number',
    );
  }

  /**
   * The CoinGecko coin for a token contract, such as a tokenized stock's
   * Solana mint (`/coins/solana/contract/{mint}`), or null when CoinGecko
   * lists none. Answers are cached: found ids for the process, misses for an
   * hour, so a stock listed later is picked up.
   */
  async coinIdByContract(
    platform: string,
    address: string,
  ): Promise<string | null> {
    const key = `${platform}:${address}`;
    const cached = this.contractIds.get(key);
    if (cached && (cached.id !== null || Date.now() < cached.until))
      return cached.id;
    const body = await this.get<{ id?: unknown }>(
      `/coins/${encodeURIComponent(platform)}/contract/${encodeURIComponent(address)}`,
      {
        localization: 'false',
        tickers: 'false',
        market_data: 'false',
        community_data: 'false',
        developer_data: 'false',
        sparkline: 'false',
      },
      true,
    );
    const id = body && typeof body.id === 'string' && body.id ? body.id : null;
    this.contractIds.set(key, { id, until: Date.now() + MISS_TTL });
    return id;
  }

  /**
   * Live USD market data for coins (`/simple/price`). Coins CoinGecko does not
   * return are left out; malformed numbers become undefined, never zero.
   */
  async marketQuotes(ids: string[]): Promise<Record<string, CoinMarketQuote>> {
    if (!ids.length) return {};
    const body = await this.get<Record<string, unknown>>('/simple/price', {
      ids: ids.join(','),
      vs_currencies: 'usd',
      include_market_cap: 'true',
      include_24hr_vol: 'true',
      include_24hr_change: 'true',
      include_last_updated_at: 'true',
    });
    const quotes: Record<string, CoinMarketQuote> = {};
    for (const id of ids) {
      const row = body?.[id];
      if (!row || typeof row !== 'object') continue;
      const value = row as Record<string, unknown>;
      const price = finite(value.usd);
      if (price === undefined || price <= 0) continue;
      const updated = finite(value.last_updated_at);
      quotes[id] = {
        priceUsd: price,
        change24hPct: finite(value.usd_24h_change),
        volume24hUsd: finite(value.usd_24h_vol),
        marketCapUsd: finite(value.usd_market_cap),
        updatedAt: updated === undefined ? undefined : new Date(updated * 1000),
      };
    }
    return quotes;
  }

  /**
   * Holder count and distribution for a Solana mint (onchain Token Info,
   * beta), or null when CoinGecko has no holder data for it.
   */
  async tokenHolders(mint: string): Promise<TokenHolderInfo | null> {
    const body = await this.get<unknown>(
      `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/info`,
      {},
      true,
    );
    return parseTokenHolders(body);
  }

  /**
   * Holder counts over time for a Solana mint (Holders Chart, beta; Analyst
   * plan and above). `30` gives daily points.
   */
  async holdersChart(
    mint: string,
    days: '7' | '30' | 'max',
  ): Promise<[number, number][]> {
    const body = await this.get<unknown>(
      `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/holders_chart`,
      { days },
      true,
    );
    return parseHoldersChart(body);
  }

  /** A GET against the API; null on 404 when `missingIsNull`. */
  private async get<T>(
    path: string,
    query: Record<string, string>,
    missingIsNull = false,
  ): Promise<T | null> {
    if (!this.apiKey)
      throw new CoinGeckoUnavailableError('COINGECKO_API_KEY is not set');
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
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
    if (missingIsNull && res.status === 404) return null;
    if (!res.ok)
      throw new CoinGeckoUnavailableError(`CoinGecko returned ${res.status}`);
    return (await res.json()) as T;
  }
}

/**
 * Tiingo split- and dividend-adjusted daily prices, the history behind the
 * strategy gates. The token is read from a file by the caller and sent only
 * as a request header; it is never logged or written anywhere.
 */

export interface DailyBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

/** Tiingo refused for the rate limit; stop and try again on the next run. */
export class TiingoRateLimitError extends Error {
  constructor() {
    super('Tiingo rate limit reached');
    this.name = 'TiingoRateLimitError';
  }
}

/** Tiingo has no daily prices for this ticker, such as a private company. */
export class TiingoUnknownTickerError extends Error {
  constructor(readonly ticker: string) {
    super(`Tiingo has no daily prices for ${ticker}`);
    this.name = 'TiingoUnknownTickerError';
  }
}

/** Any other failed request, with its status only. */
export class TiingoRequestError extends Error {
  constructor(readonly status: number) {
    super(`Tiingo request failed with ${status}`);
    this.name = 'TiingoRequestError';
  }
}

/** Tiingo spells share classes with a dash: BRK.B is BRK-B. */
export const tiingoTicker = (ticker: string) =>
  ticker.trim().toUpperCase().replace(/\./g, '-');

const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

/** The adjusted bars of a Tiingo response, skipping malformed rows. */
export function parseTiingoBars(body: unknown): DailyBar[] {
  if (!Array.isArray(body)) return [];
  return body.flatMap((row: unknown): DailyBar[] => {
    if (typeof row !== 'object' || row === null) return [];
    const r = row as Record<string, unknown>; // checked: a non-null object
    if (
      typeof r.date !== 'string' ||
      !isNum(r.adjOpen) ||
      !isNum(r.adjHigh) ||
      !isNum(r.adjLow) ||
      !isNum(r.adjClose)
    )
      return [];
    return [
      {
        date: r.date,
        open: r.adjOpen,
        high: r.adjHigh,
        low: r.adjLow,
        close: r.adjClose,
        ...(isNum(r.adjVolume) ? { volume: r.adjVolume } : {}),
      },
    ];
  });
}

type Fetch = typeof fetch;

/** Daily bars for one ticker from `start` to `end` (YYYY-MM-DD). */
export async function fetchTiingoDaily(
  token: string,
  ticker: string,
  start: string,
  end: string,
  fetchImpl: Fetch = fetch,
): Promise<DailyBar[]> {
  const url = new URL(
    `https://api.tiingo.com/tiingo/daily/${encodeURIComponent(tiingoTicker(ticker))}/prices`,
  );
  url.searchParams.set('startDate', start);
  url.searchParams.set('endDate', end);
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json', Authorization: `Token ${token}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 429) throw new TiingoRateLimitError();
  if (response.status === 404) throw new TiingoUnknownTickerError(ticker);
  if (!response.ok) throw new TiingoRequestError(response.status);
  return parseTiingoBars(await response.json());
}

import { createHash } from 'node:crypto';

/**
 * The frozen input of the portfolio baselines: sessions, as-first-printed
 * candles, opening token quotes, and the events a careless backtest leaks
 * through (late revisions, splits, listings, delistings, news that arrives
 * after its event). Every record carries the time Oren could first have
 * seen it, and the point-in-time view reads only by that time.
 *
 * Prices are integer micro-USDC per whole share and depth is micro-USDC,
 * so execution runs on exact bigint amounts. No public point-in-time token
 * quote history is committed to the repo, so `syntheticDataset` builds one
 * from a seeded integer-only generator. Its dates are in the 2030s on
 * purpose: nothing in it can be read as a record of a real market.
 */

export const SHARE_DECIMALS = 8;
export const PRICE_DECIMALS = 6;

/** Session clock, as UTC offsets from the session date's midnight. */
export const CLOCK = {
  openMs: (14 * 60 + 30) * 60_000,
  closeMs: 21 * 60 * 60_000,
  /** A close is published this long after the bell. */
  publishLagMs: 15 * 60_000,
  /** Decisions run after the close is published. */
  decideMs: (21 * 60 + 30) * 60_000,
} as const;

export const openAt = (date: string) =>
  Date.parse(`${date}T00:00:00Z`) + CLOCK.openMs;
export const closePublishedAt = (date: string) =>
  Date.parse(`${date}T00:00:00Z`) + CLOCK.closeMs + CLOCK.publishLagMs;
export const decisionAt = (date: string) =>
  Date.parse(`${date}T00:00:00Z`) + CLOCK.decideMs;

export interface Bar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

/** The opening token quote used to fill orders decided the session before. */
export interface Quote {
  quotedAt: number;
  mid: number;
  spreadBps: number;
  depthUsdcRaw: number;
  route: boolean;
  marketOpen: boolean;
}

export interface Revision {
  asset: string;
  date: string;
  originalClose: number;
  revisedClose: number;
  availableAt: number;
}

export interface Split {
  asset: string;
  exDate: string;
  /** New shares per old share, as a fraction. */
  numerator: number;
  denominator: number;
  availableAt: number;
}

export interface Listing {
  asset: string;
  listedFrom: string;
  delisting?: { date: string; cashPerShare: number; availableAt: number };
}

export interface NewsItem {
  id: string;
  asset: string;
  headline: string;
  /** What the source stamps on the item. */
  publishedAt: number;
  /** When Oren first could have read it. Only this decides visibility. */
  availableAt: number;
}

export type InjectionKind =
  | 'future_news'
  | 'backdated_news'
  | 'revised_candle'
  | 'split'
  | 'delisting'
  | 'late_listing'
  | 'halt'
  | 'stale_quote'
  | 'missing_route'
  | 'wide_spread'
  | 'thin_depth'
  | 'impossible_quote';

export interface Injection {
  kind: InjectionKind;
  asset: string;
  date: string;
}

export interface Window {
  from: string;
  to: string;
}

export interface Dataset {
  id: string;
  source: {
    kind: 'synthetic' | 'public';
    generator: string | null;
    seed: number | null;
    description: string;
  };
  sessions: string[];
  /** The asset the rules trade and read as the market index. */
  index: string;
  assets: string[];
  listings: Listing[];
  bars: Record<string, Bar[]>;
  quotes: Record<string, Record<string, Quote>>;
  revisions: Revision[];
  splits: Split[];
  news: NewsItem[];
  injections: Injection[];
  windows: { dev: Window; holdout: Window; sealedFrom: string };
}

/** Canonical JSON (sorted keys) so the hash does not depend on construction order. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map(
        (k) =>
          `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`,
      )
      .join(',')}}`;
  return JSON.stringify(value);
}

export const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

export const datasetHash = (ds: Dataset) => sha256(canonicalJson(ds));

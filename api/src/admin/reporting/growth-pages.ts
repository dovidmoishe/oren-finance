import { isIP } from 'node:net';
import { dailySources } from './growth-breakdowns';

/** Where a visit came from, from the site that started it. */
export const CHANNELS = ['search', 'social', 'ai', 'other', 'direct'] as const;
export type Channel = (typeof CHANNELS)[number];
export type ChannelFilter = Channel | 'all';
export type PageGrouping = 'path' | 'route';

/** Rollup grains read by the page report. Dimensions join the referrer and the path with a space. */
export const PAGE_REFERRER_GRAIN = 'page_referrer';
export const LANDING_GRAIN = 'landing';

const MAX_PATH = 200;
const DIRECT = '(direct)';

// Host suffixes, matched on a dot boundary. AI comes before search so
// gemini.google.com is not counted as Google search.
const AI_HOSTS = [
  'chatgpt.com',
  'chat.openai.com',
  'perplexity.ai',
  'claude.ai',
  'gemini.google.com',
  'copilot.microsoft.com',
  'you.com',
  'phind.com',
];
const SEARCH_HOSTS = [
  'bing.com',
  'duckduckgo.com',
  'search.yahoo.com',
  'yahoo.com',
  'yandex.ru',
  'yandex.com',
  'baidu.com',
  'ecosia.org',
  'search.brave.com',
  'startpage.com',
  'qwant.com',
  'naver.com',
  'seznam.cz',
  'sogou.com',
  'so.com',
  'aol.com',
  'ask.com',
  'kagi.com',
  // The Google app on Android sends its package name.
  'com.google.android.googlequicksearchbox',
];
const SOCIAL_HOSTS = [
  't.co',
  'x.com',
  'twitter.com',
  'facebook.com',
  'fb.com',
  'instagram.com',
  'threads.net',
  'linkedin.com',
  'lnkd.in',
  'reddit.com',
  'youtube.com',
  'youtu.be',
  'tiktok.com',
  't.me',
  'telegram.org',
  'discord.com',
  'whatsapp.com',
  'pinterest.com',
  'news.ycombinator.com',
  'bsky.app',
  'warpcast.com',
  'farcaster.xyz',
  'medium.com',
  'substack.com',
];

function matchesHost(host: string, list: string[]): boolean {
  return list.some((entry) => host === entry || host.endsWith(`.${entry}`));
}

/** Google runs search on many country domains: google.com, google.co.uk, google.com.ng. */
function isGoogleSearch(host: string): boolean {
  return /(^|\.)google(\.[a-z]{2,3}){1,2}$/.test(host);
}

/** Classifies a referrer key from the rollup. Own sites and bare addresses are direct, as in the referrer report. */
export function referrerChannel(key: string, ownHosts: Set<string>): Channel {
  if (!key || key === DIRECT || ownHosts.has(key) || isIP(key) !== 0) {
    return 'direct';
  }
  if (matchesHost(key, AI_HOSTS)) return 'ai';
  if (isGoogleSearch(key) || matchesHost(key, SEARCH_HOSTS)) return 'search';
  if (matchesHost(key, SOCIAL_HOSTS)) return 'social';
  return 'other';
}

/**
 * Dynamic routes in the web app, most specific first. Routes marked private
 * carry a per-person id (a trade, a Wrapped card, a trader profile), so the
 * report always shows them as the pattern, never the id.
 */
export const ROUTE_PATTERNS: {
  prefix: string;
  pattern: string;
  private: boolean;
}[] = [
  { prefix: '/app/stocks/', pattern: '/app/stocks/*', private: false },
  {
    prefix: '/app/trades/review/',
    pattern: '/app/trades/review/*',
    private: true,
  },
  { prefix: '/app/leaderboard/', pattern: '/app/leaderboard/*', private: true },
  { prefix: '/leaderboard/', pattern: '/leaderboard/*', private: true },
  { prefix: '/wrapped/', pattern: '/wrapped/*', private: true },
  { prefix: '/changelog/page/', pattern: '/changelog/page/*', private: false },
  { prefix: '/changelog/', pattern: '/changelog/*', private: false },
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Wallet and transaction ids are long base58 strings; hashes are long hex.
const LONG_ID = /^(?:[1-9A-HJ-NP-Za-km-z]{32,90}|[0-9a-f]{32,})$/;

function looksLikeId(segment: string): boolean {
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    // A malformed escape is checked as written.
  }
  return (
    decoded.includes('@') ||
    UUID.test(decoded) ||
    LONG_ID.test(decoded) ||
    /^\d{6,}$/.test(decoded)
  );
}

/**
 * The path a report may show. Drops any query string or fragment and a
 * trailing slash, caps the length, shows private routes as their pattern, and
 * replaces id-like segments (emails, uuids, wallet addresses, long numbers)
 * outside stock pages with ":id". Stock pages keep their asset id, which is public.
 */
export function pagePath(raw: string): string {
  let path = raw.split(/[?#]/, 1)[0] ?? '';
  if (!path.startsWith('/')) path = `/${path}`;
  path = path.slice(0, MAX_PATH);
  if (path.length > 1) path = path.replace(/\/+$/, '') || '/';
  const route = ROUTE_PATTERNS.find((item) => path.startsWith(item.prefix));
  if (route?.private) return route.pattern;
  if (route?.prefix === '/app/stocks/') return path;
  return path
    .split('/')
    .map((segment) => (segment && looksLikeId(segment) ? ':id' : segment))
    .join('/');
}

/** The route a path belongs to: "/app/stocks/aapl" becomes "/app/stocks/*". Other paths stay as they are. */
export function routeOf(path: string): string {
  return (
    ROUTE_PATTERNS.find((item) => path.startsWith(item.prefix))?.pattern ?? path
  );
}

/** A filter such as "/app/stocks/*" (that route) or "/agents" (that page). */
export function matchesFilter(path: string, filter: string | null): boolean {
  if (!filter) return true;
  if (filter.endsWith('/*')) return path.startsWith(filter.slice(0, -1));
  return path === filter;
}

export interface PageMetricRow {
  day: string;
  source: string;
  grain: string;
  dimension: string;
  pageviews: number;
  sessions: number;
  dailyUniques: number;
}

export interface PageRow {
  key: string;
  pageviews: number;
  /** Visits that included the page. */
  visits: number;
  /** Daily unique visitors, added up across days and grouped pages. */
  visitors: number;
}

export interface PageList {
  rows: PageRow[];
  /** Totals across every matching page, including those past the row limit. */
  total: Omit<PageRow, 'key'>;
  /** Pages past the row limit. */
  otherPages: number;
}

export interface PageBreakdownOptions {
  channel: ChannelFilter;
  group: PageGrouping;
  match: string | null;
  limit: number;
  ownHosts: Set<string>;
}

export interface PageBreakdown {
  pages: PageList;
  landings: PageList;
  /** Visits by channel for the whole range, from the referrer rollup. */
  channels: { channel: Channel; visits: number }[];
  /** First day in the range with landing and per-source page data, or null when none. */
  splitFrom: string | null;
}

/** Splits a "referrer path" dimension. Referrer keys never contain a space. */
export function splitDimension(dimension: string): {
  referrer: string;
  path: string;
} {
  const space = dimension.indexOf(' ');
  if (space < 0) return { referrer: DIRECT, path: dimension };
  return {
    referrer: dimension.slice(0, space),
    path: dimension.slice(space + 1),
  };
}

function list(
  totals: Map<string, PageRow>,
  limit: number,
  order: (a: PageRow, b: PageRow) => number,
): PageList {
  const sorted = [...totals.values()].sort(
    (a, b) => order(a, b) || a.key.localeCompare(b.key),
  );
  const total = { pageviews: 0, visits: 0, visitors: 0 };
  for (const row of sorted) {
    total.pageviews += row.pageviews;
    total.visits += row.visits;
    total.visitors += row.visitors;
  }
  return {
    rows: sorted.slice(0, limit),
    total,
    otherPages: Math.max(0, sorted.length - limit),
  };
}

function add(totals: Map<string, PageRow>, key: string, row: PageMetricRow) {
  const entry = totals.get(key) ?? {
    key,
    pageviews: 0,
    visits: 0,
    visitors: 0,
  };
  entry.pageviews += row.pageviews;
  entry.visits += row.sessions;
  entry.visitors += row.dailyUniques;
  totals.set(key, entry);
}

/**
 * Top pages and landing pages for a range, from the daily rollup. Each day
 * uses one collector, as in the traffic report. "All sources" pages read the
 * path rollup, which has the longest history; a source filter and landing
 * pages read the per-referrer rollups, which start later.
 */
export function pageBreakdown(
  metrics: PageMetricRow[],
  options: PageBreakdownOptions,
): PageBreakdown {
  const sources = dailySources(metrics);
  const pages = new Map<string, PageRow>();
  const landings = new Map<string, PageRow>();
  const channels = new Map<Channel, number>(CHANNELS.map((item) => [item, 0]));
  let splitFrom: string | null = null;
  const keyOf = (rawPath: string) => {
    const path = pagePath(rawPath);
    if (!matchesFilter(path, options.match)) return null;
    return options.group === 'route' ? routeOf(path) : path;
  };
  for (const row of metrics) {
    if (sources.get(row.day) !== row.source) continue;
    if (row.grain === 'referrer') {
      const channel = referrerChannel(row.dimension, options.ownHosts);
      channels.set(channel, (channels.get(channel) ?? 0) + row.sessions);
      continue;
    }
    if (row.grain === 'path') {
      if (options.channel !== 'all') continue;
      const key = keyOf(row.dimension);
      if (key) add(pages, key, row);
      continue;
    }
    if (row.grain !== PAGE_REFERRER_GRAIN && row.grain !== LANDING_GRAIN)
      continue;
    if (!splitFrom || row.day < splitFrom) splitFrom = row.day;
    const { referrer, path } = splitDimension(row.dimension);
    if (
      options.channel !== 'all' &&
      referrerChannel(referrer, options.ownHosts) !== options.channel
    )
      continue;
    if (row.grain === PAGE_REFERRER_GRAIN && options.channel === 'all')
      continue;
    const key = keyOf(path);
    if (key) add(row.grain === LANDING_GRAIN ? landings : pages, key, row);
  }
  return {
    pages: list(
      pages,
      options.limit,
      (a, b) => b.pageviews - a.pageviews || b.visitors - a.visitors,
    ),
    landings: list(
      landings,
      options.limit,
      (a, b) => b.visits - a.visits || b.pageviews - a.pageviews,
    ),
    channels: CHANNELS.map((channel) => ({
      channel,
      visits: channels.get(channel) ?? 0,
    })),
    splitFrom,
  };
}

export interface PageQuery {
  channel: ChannelFilter;
  group: PageGrouping;
  match: string | null;
}

/** Reads the page report's filters. Returns an error message for a bad value. */
export function parsePageQuery(input: {
  channel?: string;
  group?: string;
  match?: string;
}): PageQuery | { error: string } {
  const channel = input.channel || 'all';
  if (!isChannelFilter(channel)) {
    return { error: `channel must be all or one of ${CHANNELS.join(', ')}` };
  }
  const group = input.group || 'path';
  if (group !== 'path' && group !== 'route') {
    return { error: 'group must be path or route' };
  }
  const match = input.match?.trim() || null;
  if (
    match &&
    (match.length > MAX_PATH || !/^\/[A-Za-z0-9/_.~%:-]*(\/\*)?$/.test(match))
  ) {
    return { error: 'match must be a path such as /agents or /app/stocks/*' };
  }
  return { channel, group, match };
}

function isChannelFilter(value: string): value is ChannelFilter {
  return value === 'all' || (CHANNELS as readonly string[]).includes(value);
}

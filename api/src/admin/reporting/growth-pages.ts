import { isIP } from 'node:net';
import { dailySources } from './growth-breakdowns';
import {
  matchesFilter,
  MAX_PATH,
  pagePath,
  routeOf,
} from './growth-page-paths';

/** Where a visit came from, from the site that started it. */
export const CHANNELS = ['search', 'social', 'ai', 'other', 'direct'] as const;
export type Channel = (typeof CHANNELS)[number];
export type ChannelFilter = Channel | 'all';
export type PageGrouping = 'path' | 'route';

/**
 * Rollup grains read by the page report. Referrer grains join the referrer and
 * the path or route with a space. Route grains count each visit once across
 * every page that a dynamic route such as "/app/stocks/*" combines.
 */
export const PAGE_REFERRER_GRAIN = 'page_referrer';
export const LANDING_GRAIN = 'landing';
export const ROUTE_GRAIN = 'route';
export const ROUTE_REFERRER_GRAIN = 'route_referrer';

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
  /** Daily unique visitors, added up across days. */
  visitors: number;
}

export interface PageList {
  rows: PageRow[];
  /**
   * Totals across every matching page, including those past the row limit.
   * Each row's counts are added up, so a visit to two listed pages counts in both.
   */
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
 * Decides the row a page adds to. Grouped by route, a page whose route has a
 * route row that day adds to nothing: the route row already counts its visits
 * once. Route rows cover whole routes, so a filter for one page reads its page rows.
 */
function pageKeyer(
  metrics: PageMetricRow[],
  sources: Map<string, string>,
  options: PageBreakdownOptions,
) {
  const useRouteRows =
    options.group === 'route' &&
    (!options.match || options.match.endsWith('/*'));
  const routeRows = new Set<string>();
  for (const row of metrics) {
    if (
      sources.get(row.day) === row.source &&
      (row.grain === ROUTE_GRAIN || row.grain === ROUTE_REFERRER_GRAIN)
    )
      routeRows.add(`${row.day} ${row.grain} ${row.dimension}`);
  }
  /** routeGrain is null for landing pages, which add up exactly. */
  const keyOf = (
    rawPath: string,
    day: string,
    routeGrain: string | null,
    referrer?: string,
  ) => {
    const path = pagePath(rawPath);
    if (!matchesFilter(path, options.match)) return null;
    if (options.group === 'path') return path;
    const route = routeOf(path);
    const dimension = referrer === undefined ? route : `${referrer} ${route}`;
    if (
      useRouteRows &&
      routeGrain &&
      route !== path &&
      routeRows.has(`${day} ${routeGrain} ${dimension}`)
    )
      return null;
    return route;
  };
  return { useRouteRows, keyOf };
}

/**
 * Top pages and landing pages for a range, from the daily rollup. Each day
 * uses one collector, as in the traffic report. "All sources" pages read the
 * path rollup, which has the longest history; a source filter and landing
 * pages read the per-referrer rollups, which start later.
 *
 * Grouped by route, a combined route such as "/app/stocks/*" reads the route
 * rollups, which count a visit to two of its pages once. Days rolled up
 * before those rollups existed have no route rows, so their pages are added
 * up instead. Landing pages and source counts add up exactly, because a visit
 * has one landing page and one referrer.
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
  const { useRouteRows, keyOf } = pageKeyer(metrics, sources, options);
  const all = options.channel === 'all';
  const inChannel = (referrer: string) =>
    all || referrerChannel(referrer, options.ownHosts) === options.channel;
  for (const row of metrics) {
    if (sources.get(row.day) !== row.source) continue;
    if (row.grain === 'referrer') {
      const channel = referrerChannel(row.dimension, options.ownHosts);
      channels.set(channel, (channels.get(channel) ?? 0) + row.sessions);
    } else if (row.grain === 'path') {
      const key = all && keyOf(row.dimension, row.day, ROUTE_GRAIN);
      if (key) add(pages, key, row);
    } else if (row.grain === ROUTE_GRAIN) {
      if (useRouteRows && all && matchesFilter(row.dimension, options.match))
        add(pages, row.dimension, row);
    } else if (row.grain === ROUTE_REFERRER_GRAIN) {
      const { referrer, path } = splitDimension(row.dimension);
      if (
        useRouteRows &&
        !all &&
        inChannel(referrer) &&
        matchesFilter(path, options.match)
      )
        add(pages, path, row);
    } else if (
      row.grain === PAGE_REFERRER_GRAIN ||
      row.grain === LANDING_GRAIN
    ) {
      if (!splitFrom || row.day < splitFrom) splitFrom = row.day;
      const { referrer, path } = splitDimension(row.dimension);
      if (!inChannel(referrer)) continue;
      if (row.grain === LANDING_GRAIN) {
        const key = keyOf(path, row.day, null);
        if (key) add(landings, key, row);
      } else if (!all) {
        const key = keyOf(path, row.day, ROUTE_REFERRER_GRAIN, referrer);
        if (key) add(pages, key, row);
      }
    }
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

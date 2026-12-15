/** Longest path a report shows. Collection caps raw paths at the same length. */
export const MAX_PATH = 200;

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

export interface PageKey {
  raw: string;
  /** The path the report shows, from pagePath. */
  page: string;
  /** The route that combines this page with others, or null when the page stands alone. */
  route: string | null;
}

/**
 * Report keys for raw pageview paths. The rollup groups by these instead of
 * the raw path, so a visit that opens two pages the report shows as one (two
 * Wrapped cards, two ids under one ":id") or as one route (two stock pages)
 * counts once there.
 */
export function pageKeys(paths: string[]): PageKey[] {
  return paths.map((raw) => {
    const page = pagePath(raw);
    const route = routeOf(page);
    return { raw, page, route: route === page ? null : route };
  });
}

/** A filter such as "/app/stocks/*" (that route) or "/agents" (that page). */
export function matchesFilter(path: string, filter: string | null): boolean {
  if (!filter) return true;
  if (filter.endsWith('/*')) return path.startsWith(filter.slice(0, -1));
  return path === filter;
}

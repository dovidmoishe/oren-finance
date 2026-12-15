// The page report from GET /api/admin/reports/pages, parsed before use.
// It mirrors apps/api/src/admin/reporting/growth-pages.service.ts.

export const PAGE_CHANNELS = [
  "search",
  "social",
  "ai",
  "other",
  "direct",
] as const;
export type PageChannel = (typeof PAGE_CHANNELS)[number];
export type PageChannelFilter = PageChannel | "all";
export type PageGrouping = "path" | "route";

export interface PageRow {
  key: string;
  pageviews: number;
  visits: number;
  /** Daily unique visitors, added up across days and grouped pages. */
  visitors: number;
}
export interface PageList {
  rows: PageRow[];
  total: Omit<PageRow, "key">;
  otherPages: number;
}
export interface PageReport {
  timezone: string;
  channel: PageChannelFilter;
  group: PageGrouping;
  match: string | null;
  routes: string[];
  pages: PageList;
  landings: PageList;
  channels: { channel: PageChannel; visits: number }[];
  /** First day with landing pages and source filters, or null when the range has none. */
  splitFrom: string | null;
}

export interface PageFilters {
  channel: PageChannelFilter;
  group: PageGrouping;
  /** A route such as "/app/stocks/*", or "" for every page. */
  match: string;
}

export const channelLabels: Record<PageChannelFilter, string> = {
  all: "All sources",
  search: "Search",
  social: "Social",
  ai: "AI assistants",
  other: "Other sites",
  direct: "Direct",
};

/** Query string for the page report's filters, added after the date range. */
export function pageFilterParams(filters: PageFilters): string {
  const params = new URLSearchParams();
  if (filters.channel !== "all") params.set("channel", filters.channel);
  if (filters.group !== "path") params.set("group", filters.group);
  if (filters.match) params.set("match", filters.match);
  const query = params.toString();
  return query ? `&${query}` : "";
}

export class PageReportShapeError extends Error {
  constructor(path: string) {
    super(`Unexpected page report at ${path}`);
    this.name = "PageReportShapeError";
  }
}

type Json = Record<string, unknown>;

function object(value: unknown, path: string): Json {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new PageReportShapeError(path);
  // Checked above: a non-null, non-array object.
  return value as Json;
}
function count(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    throw new PageReportShapeError(path);
  return value;
}
function text(value: unknown, path: string): string {
  if (typeof value !== "string") throw new PageReportShapeError(path);
  return value;
}
function array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new PageReportShapeError(path);
  return value;
}
function oneOf<T extends string>(
  value: unknown,
  options: readonly T[],
  path: string,
): T {
  const found = options.find((option) => option === value);
  if (found === undefined) throw new PageReportShapeError(path);
  return found;
}
function day(value: unknown, path: string): string | null {
  if (value === null) return null;
  const parsed = text(value, path);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(parsed)) throw new PageReportShapeError(path);
  return parsed;
}

function pageList(value: unknown, path: string): PageList {
  const list = object(value, path);
  const total = object(list.total, `${path}.total`);
  return {
    rows: array(list.rows, `${path}.rows`).map((item, index) => {
      const row = object(item, `${path}.rows[${index}]`);
      return {
        key: text(row.key, `${path}.rows[${index}].key`),
        pageviews: count(row.pageviews, `${path}.rows[${index}].pageviews`),
        visits: count(row.visits, `${path}.rows[${index}].visits`),
        visitors: count(row.visitors, `${path}.rows[${index}].visitors`),
      };
    }),
    total: {
      pageviews: count(total.pageviews, `${path}.total.pageviews`),
      visits: count(total.visits, `${path}.total.visits`),
      visitors: count(total.visitors, `${path}.total.visitors`),
    },
    otherPages: count(list.otherPages, `${path}.otherPages`),
  };
}

export function parsePageReport(value: unknown): PageReport {
  const report = object(value, "$");
  return {
    timezone: text(report.timezone, "$.timezone"),
    channel: oneOf(report.channel, ["all", ...PAGE_CHANNELS], "$.channel"),
    group: oneOf(report.group, ["path", "route"], "$.group"),
    match:
      report.match === null ? null : text(report.match, "$.match"),
    routes: array(report.routes, "$.routes").map((item, index) =>
      text(item, `$.routes[${index}]`),
    ),
    pages: pageList(report.pages, "$.pages"),
    landings: pageList(report.landings, "$.landings"),
    channels: array(report.channels, "$.channels").map((item, index) => {
      const entry = object(item, `$.channels[${index}]`);
      return {
        channel: oneOf(entry.channel, PAGE_CHANNELS, `$.channels[${index}]`),
        visits: count(entry.visits, `$.channels[${index}].visits`),
      };
    }),
    splitFrom: day(report.splitFrom, "$.splitFrom"),
  };
}

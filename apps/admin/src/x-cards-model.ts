// The X card campaign report from GET /api/admin/reports/x-cards, parsed before
// use. It mirrors apps/api/src/admin/reporting/x-card-report.controller.ts.

export interface XCardReport {
  days: number;
  cards: number;
  fromPosts: number;
  fromInterests: number;
  referred: number;
  sharedCards: number;
  postClicks: number;
  shareClicks: number;
  downloads: number;
  linkCopies: number;
  topReferrers: { username: string; cards: number }[];
  optOuts: { total: number; inPeriod: number };
  baskets: { created: number; requestedUsd: number };
  xCredits: { spentUsd: number; loadedUsd: number | null };
}

export class XCardReportShapeError extends Error {
  constructor(path: string) {
    super(`Unexpected X card report at ${path}`);
    this.name = "XCardReportShapeError";
  }
}

type Json = Record<string, unknown>;
function object(value: unknown, path: string): Json {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new XCardReportShapeError(path);
  // Checked above: a non-null, non-array object.
  return value as Json;
}
function count(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    throw new XCardReportShapeError(path);
  return value;
}

export function parseXCardReport(value: unknown): XCardReport {
  const report = object(value, "$");
  const numbers = (keys: readonly string[], from: Json, path: string) =>
    Object.fromEntries(keys.map((key) => [key, count(from[key], `${path}.${key}`)]));
  const baskets = object(report.baskets, "$.baskets");
  const credits = object(report.xCredits, "$.xCredits");
  const optOuts = object(report.optOuts, "$.optOuts");
  if (!Array.isArray(report.topReferrers))
    throw new XCardReportShapeError("$.topReferrers");
  return {
    // Every key in this list was just read as a count, so the object has them all.
    ...(numbers(
      [
        "days",
        "cards",
        "fromPosts",
        "fromInterests",
        "referred",
        "sharedCards",
        "postClicks",
        "shareClicks",
        "downloads",
        "linkCopies",
      ],
      report,
      "$",
    ) as Omit<XCardReport, "topReferrers" | "optOuts" | "baskets" | "xCredits">),
    topReferrers: report.topReferrers.map((item, index) => {
      const row = object(item, `$.topReferrers[${index}]`);
      if (typeof row.username !== "string")
        throw new XCardReportShapeError(`$.topReferrers[${index}].username`);
      return { username: row.username, cards: count(row.cards, `$.topReferrers[${index}].cards`) };
    }),
    optOuts: {
      total: count(optOuts.total, "$.optOuts.total"),
      inPeriod: count(optOuts.inPeriod, "$.optOuts.inPeriod"),
    },
    baskets: {
      created: count(baskets.created, "$.baskets.created"),
      requestedUsd: count(baskets.requestedUsd, "$.baskets.requestedUsd"),
    },
    xCredits: {
      spentUsd: count(credits.spentUsd, "$.xCredits.spentUsd"),
      loadedUsd:
        credits.loadedUsd === null ? null : count(credits.loadedUsd, "$.xCredits.loadedUsd"),
    },
  };
}

/** Days from `from` through today, as the X card report counts back from now. */
export function daysSince(from: string, today: string) {
  const days = Math.round((Date.parse(today) - Date.parse(from)) / 86_400_000) + 1;
  return Math.min(365, Math.max(1, days));
}

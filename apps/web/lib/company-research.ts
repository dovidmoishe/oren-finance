import { formatCompactCurrency, formatCurrencyWords, formatDate } from "@/components/ui";
import type { MessageKey, Translate } from "@/i18n/i18n";
import type {
  CompanyCitationView,
  CompanyMetricView,
  CompanyPeriodView,
  CompanyResearchData,
  StockResearch,
} from "@/types";

/**
 * Pure helpers behind the research panel: which writer views to contrast, how
 * SEC filings become cards and citations, and how briefing links are parsed.
 */

export const SEC_ARCHIVE = "https://www.sec.gov/Archives/edgar/data/";
// The API appends this English line to every briefing; the panel shows the
// translated disclaimer once instead.
export const COMPANY_DISCLAIMER =
  "Filing facts, not the Oren Score, not a recommendation.";

export type ResearchOpinion = NonNullable<StockResearch["opinions"]["data"]>["items"][number];
export type SourceFiling = ReturnType<typeof sourceFilings>[number];
export type CompanyCard = ReturnType<typeof companyCards>[number];

export function dateLabel(t: Translate, value: string | undefined, locale: string, timeZone: string) {
  return formatDate(value, locale, timeZone, t("research.timeUnavailable"));
}

/** The first bullish view and a bearish one from a different writer, skipping exits. */
export function opposingViews(items: ResearchOpinion[] | undefined) {
  const bullish = items?.find(
    (item) =>
      item.stance === "BULLISH" && item.action?.toUpperCase() !== "EXIT",
  );
  const bearish = items?.find(
    (item) =>
      item.stance === "BEARISH" &&
      item.action?.toUpperCase() !== "EXIT" &&
      item.author.toLowerCase() !== bullish?.author.toLowerCase(),
  );
  return { bullish, bearish };
}

type ResearchNewsItem = NonNullable<StockResearch["news"]["data"]>[number];

/** News the panel can cite: an https link and a parseable date, at most three. */
export function citableNews(items: ResearchNewsItem[] | undefined) {
  return (items ?? [])
    .filter(
      (item) =>
        item.url?.startsWith("https://") &&
        Number.isFinite(Date.parse(item.publishedAt)),
    )
    .slice(0, 3);
}

export function briefingParts(
  line: string,
): Array<
  | { kind: "text"; text: string }
  | { kind: "link"; label: string; url: string }
> {
  const pattern = /\[([^\]]+)\]\(([^)\s]+)\)/g;
  const parts: Array<
    | { kind: "text"; text: string }
    | { kind: "link"; label: string; url: string }
  > = [];
  let cursor = 0;
  for (const match of line.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > cursor) {
      parts.push({ kind: "text", text: line.slice(cursor, index) });
    }
    const label = match[1] ?? "";
    const url = match[2] ?? "";
    if (url.startsWith(SEC_ARCHIVE)) {
      parts.push({ kind: "link", label, url });
    } else if (label) {
      parts.push({ kind: "text", text: label });
    }
    cursor = index + match[0].length;
  }
  if (cursor < line.length) {
    parts.push({ kind: "text", text: line.slice(cursor) });
  }
  return parts;
}

export function companyAmount(value: number, locale: string, plain: boolean) {
  return plain ? formatCurrencyWords(value, locale) : formatCompactCurrency(value, locale);
}

export function companyCards(
  t: Translate,
  data: CompanyResearchData,
  locale: string,
  timeZone: string,
): Array<{
  key: string;
  title: string;
  period: string;
  range: string;
  revenue?: CompanyMetricView;
  netIncome?: CompanyMetricView;
  margin?: CompanyMetricView;
  yoy?: CompanyMetricView;
  yoyNote?: string;
}> {
  const cards = [];
  if (data.latestQuarter) {
    const period = data.latestQuarter;
    cards.push({
      key: "quarter",
      title: t("research.latestQuarter"),
      period: fiscalLabel(period),
      range: rangeLabel(t, period.start, period.end, locale, timeZone),
      revenue: period.revenue,
      netIncome: period.netIncome,
      margin: period.operatingMargin,
      yoy: period.revenueGrowth,
      yoyNote: period.fiscalQuarter
        ? t("research.vsQuarter", {
            year: period.fiscalYear - 1,
            quarter: period.fiscalQuarter,
          })
        : undefined,
    });
  }
  if (data.ttm) {
    cards.push({
      key: "ttm",
      title: t("research.ttm"),
      period: t("research.ttmPeriod"),
      range:
        data.ttm.start && data.ttm.end
          ? rangeLabel(t, data.ttm.start, data.ttm.end, locale, timeZone)
          : t("research.periodNotStated"),
      revenue: data.ttm.revenue,
      netIncome: data.ttm.netIncome,
      margin: data.ttm.operatingMargin,
      yoy: data.ttm.revenueGrowth,
      yoyNote: t("research.vsTtm"),
    });
  }
  if (data.latestAnnual) {
    const period = data.latestAnnual;
    cards.push({
      key: "year",
      title: t("research.fullYear"),
      period: fiscalLabel(period),
      range: rangeLabel(t, period.start, period.end, locale, timeZone),
      revenue: period.revenue,
      netIncome: period.netIncome,
      margin: period.operatingMargin,
      yoy: period.revenueGrowth,
      yoyNote: t("research.vsYear", { year: period.fiscalYear - 1 }),
    });
  }
  return cards;
}

export function sourceFilings(t: Translate, data: CompanyResearchData | undefined, locale: string, timeZone: string) {
  const rows = (data?.filings ?? [])
    .filter((filing) => filing.sourceUrl.startsWith(SEC_ARCHIVE))
    .map((filing) => ({
      key: filing.accession,
      form: filing.form,
      period: filing.reportDate
        ? t("research.periodEnded", { date: dateLabel(t, filing.reportDate, locale, timeZone) })
        : t("research.periodNotStated"),
      filed: dateLabel(t, filing.filed, locale, timeZone),
      filedSort: filing.filed,
      url: filing.sourceUrl,
    }));
  const byUrl = new Map(rows.map((row) => [row.url, row]));
  // Derived metrics may cite older inputs outside the recent filings list.
  for (const period of [data?.latestQuarter, data?.ttm, data?.latestAnnual]) {
    for (const metric of [period?.revenue, period?.netIncome, period?.operatingMargin, period?.revenueGrowth]) {
      for (const source of metricSources(metric)) {
        if (byUrl.has(source.sourceUrl)) continue;
        byUrl.set(source.sourceUrl, {
          key: source.sourceUrl,
          form: source.form,
          period: t("research.periodEnded", { date: dateLabel(t, source.periodEnd, locale, timeZone) }),
          filed: dateLabel(t, source.filed, locale, timeZone),
          filedSort: source.filed,
          url: source.sourceUrl,
        });
      }
    }
  }
  if (byUrl.size) {
    return [...byUrl.values()].sort(
      (a, b) =>
        b.filedSort.localeCompare(a.filedSort) || b.key.localeCompare(a.key),
    );
  }
  return (data?.links ?? [])
    .filter((link) => link.url.startsWith(SEC_ARCHIVE))
    .map((link) => ({
      key: link.url,
      form: link.label.split(" ")[0] || t("research.filingForm"),
      period: t("research.periodNotStated"),
      filed: t("research.dateUnavailable"),
      filedSort: "",
      url: link.url,
    }));
}

export function metricSources(metric?: CompanyMetricView): CompanyCitationView[] {
  const items = [metric?.citation, ...(metric?.inputCitations ?? [])].filter(
    (item): item is CompanyCitationView =>
      Boolean(item?.sourceUrl?.startsWith(SEC_ARCHIVE)),
  );
  const byUrl = new Map<string, CompanyCitationView>();
  for (const item of items) {
    const existing = byUrl.get(item.sourceUrl);
    if (!existing || item.filed > existing.filed)
      byUrl.set(item.sourceUrl, item);
  }
  return [...byUrl.values()].sort(
    (a, b) => b.filed.localeCompare(a.filed) || a.form.localeCompare(b.form),
  );
}

export function fiscalLabel(period: CompanyPeriodView) {
  return period.fiscalQuarter
    ? `FY${period.fiscalYear} Q${period.fiscalQuarter}`
    : `FY${period.fiscalYear}`;
}

export function rangeLabel(t: Translate, start: string | undefined, end: string | undefined, locale: string, timeZone: string) {
  if (!start || !end) return t("research.periodNotStated");
  return t("research.range", {
    from: dateLabel(t, start, locale, timeZone),
    to: dateLabel(t, end, locale, timeZone),
  });
}

const companyReasonKeys: Record<string, MessageKey> = {
  not_mapped: "research.reasonNotMapped",
  fund_no_statements: "research.reasonFund",
  no_coverage: "research.reasonNoCoverage",
  mint_mismatch: "research.reasonMintMismatch",
  identity_mismatch: "research.reasonIdentityMismatch",
  ambiguous_identity: "research.reasonAmbiguous",
  timeout: "research.reasonTimeout",
  rate_limited: "research.reasonRateLimited",
  provider_unavailable: "research.reasonProviderUnavailable",
  stale: "research.reasonStale",
  sec_not_configured: "research.reasonNotConfigured",
  sec_preview_disabled: "research.reasonPreview",
  sec_worker_unavailable: "research.reasonWorker",
  not_licensed: "research.reasonNotLicensed",
};

export function companyReason(reason: string): MessageKey {
  return companyReasonKeys[reason] ?? "research.reasonDefault";
}

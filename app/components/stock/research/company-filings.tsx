"use client";

import { ChevronDown, FileText } from "lucide-react";
import type { CompanyMetricView, StockResearch } from "@/types";
import { useI18n } from "@/i18n/i18n";
import {
  COMPANY_DISCLAIMER,
  briefingParts,
  companyAmount,
  companyCards,
  companyReason,
  dateLabel,
  metricSources,
  sourceFilings,
  type SourceFiling,
} from "@/lib/company-research";

const FILING_LINK_CLASS =
  "font-medium text-foreground underline decoration-foreground/40 underline-offset-2 hover:decoration-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";

export function CompanyFilings({
  company,
  onOpenSource,
}: {
  company: NonNullable<StockResearch["company"]>;
  onOpenSource: () => void;
}) {
  const { locale, timeZone, t } = useI18n();
  const data = company.data;
  const cards = data ? companyCards(t, data, locale, timeZone) : [];
  const summary = cards.find((card) => card.key === "quarter")
    ?? cards.find((card) => card.key === "year")
    ?? cards[0];
  const filings = sourceFilings(t, data, locale, timeZone);
  return (
    <article className="@container/filings min-w-0 rounded-2xl border border-border bg-panel p-4 @3xl/research:col-span-2 sm:p-5">
      <h3 className="text-base font-semibold">{t("research.performanceTitle")}</h3>
      {summary ? <p className="mt-1 text-xs leading-5 text-muted">{summary.key === "ttm" ? t("research.ttmPeriod") : summary.title} · {summary.range}</p> : null}
      {company.reason ? (
        <p className="mt-2 text-sm text-muted">
          {t(company.reason === "stale" ? "research.staleSummary" : companyReason(company.reason))}
        </p>
      ) : null}
      {summary ? (
        <dl className="mt-5 grid gap-5 @2xl/filings:grid-cols-3 @2xl/filings:gap-6">
          <MetricFact simple currency filings={filings} label={t("research.metricRevenue")} metric={summary.revenue} note={t("research.revenueExplanation")} onOpenSource={onOpenSource} />
          <MetricFact simple currency filings={filings} label={t("research.profitLabel")} metric={summary.netIncome} note={t("research.profitExplanation")} onOpenSource={onOpenSource} />
          <MetricFact simple filings={filings} label={t("research.growthLabel")} metric={summary.yoy} note={t(summary.key === "quarter" ? "research.quarterGrowthExplanation" : summary.key === "year" ? "research.yearGrowthExplanation" : "research.ttmGrowthExplanation")} onOpenSource={onOpenSource} />
        </dl>
      ) : null}
      <details className="group/details mt-5 border-t border-border pt-2">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded text-xs font-medium text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
          {t("research.reportDetails")}
          <ChevronDown aria-hidden="true" className="group-open/details:rotate-180" size={14} />
        </summary>
        <h4 className="mt-3 text-sm font-medium">{t("research.filings")}</h4>
        <p className="mt-1 text-xs leading-5 text-muted">{t("research.filingsNote")}</p>
      {cards.length ? (
        <div className="mt-5 grid gap-4 @3xl/filings:grid-cols-3">
          {cards.map((card) => (
            <section
              className="min-w-0 rounded-xl bg-panel-subtle p-4"
              key={card.key}
            >
              <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                {card.title}
              </h4>
              <p className="mt-2 text-base font-semibold tracking-tight">{card.period}</p>
              <p className="mt-1 text-xs leading-5 text-muted">{card.range}</p>
              <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4">
                <MetricFact
                  prominent
                  currency
                  filings={filings}
                  label={t("research.metricRevenue")}
                  metric={card.revenue}
                  onOpenSource={onOpenSource}
                />
                <MetricFact
                  currency
                  filings={filings}
                  label={t("research.metricNetIncome")}
                  metric={card.netIncome}
                  onOpenSource={onOpenSource}
                />
                <MetricFact
                  filings={filings}
                  label={t("research.metricMargin")}
                  metric={card.margin}
                  onOpenSource={onOpenSource}
                />
                <MetricFact
                  filings={filings}
                  label={t("research.metricYoy")}
                  metric={card.yoy}
                  note={card.yoyNote}
                  onOpenSource={onOpenSource}
                />
              </dl>
            </section>
          ))}
        </div>
      ) : data?.briefing.length ? (
        <div className="mt-3 space-y-2">
          {data.briefing
            .filter((line) => line !== COMPANY_DISCLAIMER)
            .map((line) => (
              <p className="text-sm leading-6 text-muted" key={line}>
                <BriefingText line={line} onOpenSource={onOpenSource} />
              </p>
            ))}
        </div>
      ) : null}
      {filings.length ? (
        <div className="mt-5 border-t border-border pt-3">
          <h4 className="flex min-h-9 items-center gap-2 text-xs font-medium text-muted">
            <FileText aria-hidden="true" size={14} />
            {t("research.sourceFilings")}
            <span className="rounded-full bg-panel-subtle px-2 py-0.5 tabular-nums">{filings.length}</span>
          </h4>
          <ul className="mt-2 divide-y divide-border">
            {filings.map((filing, index) => (
              <li
                className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
                key={filing.key}
              >
                <span className="text-[10px] tabular-nums text-muted">{`[${index + 1}]`}</span>
                <span className="inline-flex rounded-md border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                  {filing.form}
                </span>
                <span className="text-xs text-muted">{filing.period}</span>
                <span className="text-xs text-muted">
                  {t("research.filedOn", { date: filing.filed })}
                </span>
                <a
                  className={`ms-auto text-xs ${FILING_LINK_CLASS}`}
                  href={filing.url}
                  onClick={onOpenSource}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {t("research.viewOnSec")}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {company.fetchedAt ? (
        <p className="mt-2 text-xs text-muted">
          {t("research.fetched", { date: dateLabel(t, company.fetchedAt, locale, timeZone) })}
        </p>
      ) : null}
      </details>
    </article>
  );
}

function BriefingText({
  line,
  onOpenSource,
}: {
  line: string;
  onOpenSource: () => void;
}) {
  return briefingParts(line).map((part, index) =>
    part.kind === "link" ? (
      <a
        className={FILING_LINK_CLASS}
        href={part.url}
        key={`${part.url}-${index}`}
        onClick={onOpenSource}
        rel="noopener noreferrer"
        target="_blank"
      >
        {part.label}
      </a>
    ) : (
      <span key={`${index}-${part.text}`}>{part.text}</span>
    ),
  );
}

function MetricFact({
  label,
  metric,
  note,
  currency = false,
  prominent = false,
  simple = false,
  filings,
  onOpenSource,
}: {
  label: string;
  metric?: CompanyMetricView;
  note?: string;
  currency?: boolean;
  prominent?: boolean;
  simple?: boolean;
  filings: SourceFiling[];
  onOpenSource: () => void;
}) {
  const { locale, timeZone, t } = useI18n();
  const sources = metricSources(metric).sort((a, b) =>
    filings.findIndex((filing) => filing.url === a.sourceUrl) - filings.findIndex((filing) => filing.url === b.sourceUrl),
  );
  const available = metric?.available && metric.display;
  const value = currency && available && Number.isFinite(metric.value)
    ? companyAmount(metric.value!, locale, simple)
    : available ? metric.display : t("research.metricUnavailable");
  return (
    <div className={simple ? "min-w-0" : prominent || currency ? "col-span-2 min-w-0" : "min-w-0 border-t border-border pt-3"}>
      <dt className="text-xs leading-5 text-muted">{label}</dt>
      <dd className="mt-1">
        <p className={`flex flex-wrap items-baseline gap-x-1.5 gap-y-1 font-money font-medium tabular-nums ${simple ? "text-2xl tracking-tight" : prominent ? "text-3xl tracking-tight" : "text-xl tracking-tight"}`}>
          <span className="min-w-0 break-words" title={available ? metric.display : undefined}>{value}</span>
          {!simple && sources.length ? <span className="inline-flex flex-wrap gap-1 align-super text-[10px] font-normal tracking-normal text-muted">
            {sources.map((source) => {
              const index = filings.findIndex((filing) => filing.url === source.sourceUrl);
              const citation = t("research.citationFiled", { form: source.form, date: dateLabel(t, source.filed, locale, timeZone) });
              return <a aria-label={`${label}: ${citation}`} className="rounded hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-focus" href={source.sourceUrl} key={source.sourceUrl} onClick={onOpenSource} rel="noopener noreferrer" target="_blank" title={citation}>{`[${index + 1}]`}</a>;
            })}
          </span> : null}
        </p>
        {!simple && (currency || (metric?.derived && metric.available)) ? <p className="mt-1 min-h-4 text-[10px] text-muted">{metric?.derived && metric.available ? t("research.metricDerived") : null}</p> : null}
        {note ? <p className="mt-1 text-xs leading-5 text-muted">{note}</p> : null}
      </dd>
    </div>
  );
}

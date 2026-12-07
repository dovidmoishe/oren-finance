"use client";

import { useI18n } from "@/i18n/i18n";
import { citableNews, dateLabel, type ResearchOpinion } from "@/lib/company-research";
import type { StockResearch } from "@/types";

type CardProps = { report: StockResearch; onOpenSource: () => void };

/** Oren's own read: the deterministic score, cited news and the holder's exposure. */
export function OrenReadCard({ report, onOpenSource: recordSource }: CardProps) {
  const { locale, timeZone, t } = useI18n();
  const news = citableNews(report.news.data);
  return (
    <article className="rounded-2xl border border-border bg-panel-subtle p-4">
      <h3 className="text-sm font-semibold">{t("research.orenRead")}</h3>
      <p className="mt-2 text-sm leading-6 text-muted">
        {report.analysis.data?.summary ??
          t("research.analysisUnavailable")}
      </p>
      {report.analysis.data ? (
        <p className="mt-3 text-xs text-muted">
          {t("research.scoreLine", {
            score: Math.round(report.analysis.data.opportunityScore),
            date: dateLabel(t, report.analysis.observedAt, locale, timeZone),
          })}
        </p>
      ) : null}
      {report.news.available && news.length ? (
        <div className="mt-3 border-t border-border pt-3">
          <p className="text-xs font-medium">{t("research.citedNews")}</p>
          <ul className="mt-2 space-y-2 text-xs">
            {news.map((item) => (
              <li key={item.url}>
                <a
                  className="underline-offset-2 hover:underline"
                  href={item.url}
                  onClick={recordSource}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {item.headline}
                </a>
                <span className="ml-1 text-muted">
                  · {dateLabel(t, item.publishedAt, locale, timeZone)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {report.portfolio.available ? (
        <p className="mt-2 text-xs text-muted">
          {t("research.exposure", {
            value: report.portfolio.data
              ? t("research.exposurePercent", { percent: report.portfolio.data.allocationPercent.toFixed(1) })
              : t("research.noPosition"),
          })}
        </p>
      ) : null}
    </article>
  );
}

/** What outside writers said, with their stance, action and date. */
export function WriterViewsCard({ report, onOpenSource: recordSource }: CardProps) {
  const { locale, timeZone, t } = useI18n();
  return (
    <article className="rounded-2xl border border-border bg-panel-subtle p-4">
      <h3 className="text-sm font-semibold">{t("research.writerViews")}</h3>
      {!report.opinions.available ? (
        <p className="mt-2 text-sm text-muted">
          {report.opinions.reason === "not_enabled"
            ? t("research.opinionsDisabled")
            : t("research.opinionsFailed")}
        </p>
      ) : null}
      {report.opinions.data ? (
        <>
          <p className="mt-2 text-xs text-muted">
            {t("research.opinionsMeta", {
              writers: report.opinions.data.distinctAuthors,
              mentions: report.opinions.data.mentionCount,
              coverage: report.opinions.data.coverage,
              date: dateLabel(t, report.opinions.observedAt, locale, timeZone),
            })}
          </p>
          {report.opinions.data.window ? (
            <p className="mt-1 text-xs text-muted">
              {t("research.covered", {
                from: dateLabel(t, report.opinions.data.window.from, locale, timeZone),
                to: dateLabel(t, report.opinions.data.window.to, locale, timeZone),
              })}
            </p>
          ) : null}
          <div className="mt-3 space-y-3">
            {report.opinions.data.items.slice(0, 4).map((item) => (
              <div
                className="border-t border-border pt-3"
                key={`${item.author}-${item.url}`}
              >
                <a
                  className="text-sm font-medium text-link underline-offset-2 hover:underline"
                  href={item.url}
                  onClick={recordSource}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {item.linkLabel ?? item.author}
                  {item.sourceLabel ? (
                    <span className="font-normal text-muted"> · {item.sourceLabel}</span>
                  ) : (
                    <span className="font-normal text-muted"> · {item.source}</span>
                  )}
                </a>
                <p className="mt-1 text-xs text-muted">
                  {item.stance ?? t("research.unstated")}
                  {item.action ? ` · ${item.action}` : ""} ·{" "}
                  {dateLabel(t, item.date, locale, timeZone)}
                </p>
                <p className="mt-1 text-sm leading-5">{item.summary}</p>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </article>
  );
}

/** Whether writers disagree, quoting one bullish and one bearish view when they do. */
export function DisagreementCard({
  report,
  bullishView,
  bearishView,
  onOpenSource: recordSource,
}: CardProps & { bullishView?: ResearchOpinion; bearishView?: ResearchOpinion }) {
  const { t } = useI18n();
  return (
    <article className="rounded-2xl border border-border bg-panel-subtle p-4 @3xl/research:col-span-2">
      <h3 className="text-sm font-semibold">{t("research.disagreeTitle")}</h3>
      <p className="mt-2 text-sm leading-6 text-muted">
        {report.opinions.data?.disagreement
          ? t("research.disagree")
          : report.opinions.data?.coverage === "current"
            ? t("research.noOpposing")
            : t("research.limitedCoverage")}
      </p>
      {report.opinions.data?.disagreement &&
      bullishView &&
      bearishView ? (
        <div className="mt-3 space-y-2 border-t border-border pt-3 text-xs leading-5">
          <p>
            <a
              className="font-medium hover:underline"
              href={bullishView.url}
              onClick={recordSource}
              rel="noopener noreferrer"
              target="_blank"
            >
              {bullishView.author}
            </a>
            : {bullishView.summary}
          </p>
          <p>
            <a
              className="font-medium hover:underline"
              href={bearishView.url}
              onClick={recordSource}
              rel="noopener noreferrer"
              target="_blank"
            >
              {bearishView.author}
            </a>
            : {bearishView.summary}
          </p>
        </div>
      ) : null}
    </article>
  );
}

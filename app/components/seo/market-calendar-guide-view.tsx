"use client";

import { JsonLd } from "@/components/seo/json-ld";
import { useI18n, type Translate } from "@/i18n/i18n";
import type { ListedStock } from "@/lib/seo";
import { RELEASE_WINDOW_DAYS, calendarJsonLd, formatCivilDate, formatWallClock, type CalendarAttribution, type CalendarClosure, type CalendarRelease } from "@/lib/seo-calendar";
import type { CalendarSeoData } from "@/lib/seo-calendar-data";
import { stockLabel } from "@/lib/seo-stock";

/**
 * The calendar's public layer: the page heading, what the calendar covers, the next
 * official US releases and NYSE closures, and links to stocks. A client component so the
 * copy and dates follow the viewer's locale; it is still server-rendered for crawlers.
 * Lists show only what the API returned; when it cannot answer, the copy stands alone.
 */
export function MarketCalendarGuideView({ data, stocks }: { data: CalendarSeoData; stocks: ListedStock[] }) {
  const { t } = useI18n();
  return <section aria-labelledby="market-calendar-heading" className="mt-10 rounded-2xl border border-border bg-panel p-5">
    {/* Structured data stays English, matching the English search metadata. */}
    <JsonLd data={calendarJsonLd(data.releases)} />
    <h1 id="market-calendar-heading" className="font-display text-2xl font-semibold">{t("calendar.guide.heading")}</h1>
    <p className="mt-3 max-w-3xl text-sm leading-6 text-muted">{t("calendar.guide.intro")}</p>
    <div className="mt-8 grid gap-8 lg:grid-cols-2">
      {data.releases.length ? <Releases releases={data.releases} attribution={data.attribution} /> : null}
      {data.closures.length ? <Closures closures={data.closures} /> : null}
    </div>
    {stocks.length ? <StockLinks stocks={stocks} /> : null}
  </section>;
}

function Releases({ releases, attribution }: { releases: CalendarRelease[]; attribution: CalendarAttribution | null }) {
  const { locale, t } = useI18n();
  return <div>
    <h2 className="font-display text-lg font-semibold">{t("calendar.guide.releasesHeading", { days: RELEASE_WINDOW_DAYS })}</h2>
    <ul className="mt-4">
      {releases.map((event) => <li key={event.id} className="flex items-baseline justify-between gap-3 border-t border-border py-3 text-sm">
        <span className="min-w-0">
          <span className="font-medium">{event.title}</span>
          <span className="block text-xs text-muted">{event.agency}</span>
        </span>
        <span className="shrink-0 text-right tabular-nums text-muted">
          <time dateTime={event.dateEt}>{formatCivilDate(event.dateEt, locale)}</time>
          {event.timeEt ? <span className="block text-xs">{releaseTime(t, event.timeEt, event.timeBasis, locale)}</span> : null}
        </span>
      </li>)}
    </ul>
    {attribution?.sources.length ? <Attribution attribution={attribution} /> : null}
  </div>;
}

/** The time the agency publishes; a customary time is its standing release time. */
function releaseTime(t: Translate, timeEt: string, basis: CalendarRelease["timeBasis"], locale: string) {
  const clock = t("calendar.market.atTime", { time: formatWallClock(timeEt, locale) });
  return basis === "customary" ? t("calendar.guide.usualTime", { time: clock }) : clock;
}

/** "Dates and times from BLS and FRB." with each agency linked, joined in the viewer's language. */
function Attribution({ attribution }: { attribution: CalendarAttribution }) {
  const { locale, t } = useI18n();
  const list = new Intl.ListFormat(locale, { type: "conjunction" });
  const names = attribution.sources.map((source) => source.name);
  let next = 0;
  const links = list.formatToParts(names).map((part, index) => {
    if (part.type === "literal") return <span key={index}>{part.value}</span>;
    const source = attribution.sources[next++];
    return source ? <a key={index} className="underline underline-offset-4" href={source.url} rel="noopener noreferrer">{source.name}</a> : null;
  });
  return <p className="mt-3 text-xs leading-5 text-muted">
    {t.rich("calendar.guide.sourcesFrom", { agencies: list.format(names), links: () => links })}
    {/* The agencies' terms require their notices unchanged, so they stay in English. */}
    {attribution.notices.length ? <span lang="en"> {attribution.notices.join(" ")}</span> : null}
  </p>;
}

function Closures({ closures }: { closures: CalendarClosure[] }) {
  const { locale, t } = useI18n();
  return <div>
    <h2 className="font-display text-lg font-semibold">{t("calendar.guide.closuresHeading")}</h2>
    <ul className="mt-4">
      {closures.map((closure) => <li key={closure.date} className="flex items-baseline justify-between gap-3 border-t border-border py-3 text-sm">
        <span className="min-w-0">
          <span className="font-medium">{closure.name}</span>
          <span className="block text-xs text-muted">{closureDetail(t, closure, locale)}</span>
        </span>
        <time className="shrink-0 tabular-nums text-muted" dateTime={closure.date}>{formatCivilDate(closure.date, locale)}</time>
      </li>)}
    </ul>
  </div>;
}

function closureDetail(t: Translate, closure: CalendarClosure, locale: string) {
  const detail = closure.kind === "full_close"
    ? t("calendar.guide.marketClosed")
    : closure.closeEt
      ? t("calendar.guide.earlyCloseAt", { time: t("calendar.market.atTime", { time: formatWallClock(closure.closeEt, locale) }) })
      : t("calendar.market.earlyClose");
  return closure.provisional ? t("calendar.guide.provisional", { detail }) : detail;
}

function StockLinks({ stocks }: { stocks: ListedStock[] }) {
  const { t } = useI18n();
  return <div className="mt-8">
    <h2 className="font-display text-lg font-semibold">{t("calendar.guide.tokenizedStocksHeading")}</h2>
    <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
      <li><a className="underline underline-offset-4" href="/app/markets">{t("calendar.guide.allTokenizedStocks")}</a></li>
      {stocks.map((stock) => <li key={stock.slug}>
        <a className="text-muted underline-offset-4 hover:text-foreground hover:underline" href={`/app/stocks/${encodeURIComponent(stock.slug)}`}>
          {stockLabel(stock.stock.name, stock.stock.ticker)}
        </a>
      </li>)}
    </ul>
  </div>;
}

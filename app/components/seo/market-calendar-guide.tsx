import { JsonLd } from "@/components/seo/json-ld";
import type { ListedStock } from "@/lib/seo";
import { CALENDAR_HEADING, CALENDAR_INTRO, RELEASE_WINDOW_DAYS, calendarJsonLd, formatCivilDate, formatEtClock } from "@/lib/seo-calendar";
import type { CalendarSeoData } from "@/lib/seo-calendar-data";
import { getCalendarSeoData } from "@/lib/seo-calendar-data";
import { getPopularStocks } from "@/lib/seo-data";
import { stockLabel } from "@/lib/seo-stock";
import type { MarketEvent, UsEquityClosure } from "@/types";

const STOCK_LINKS = 8;

/**
 * The calendar's public layer in the first HTML response: the page heading, what the
 * calendar covers, the next official US releases and NYSE closures, and links to stocks.
 * Lists show only what the API returned; when it cannot answer, the copy stands alone.
 */
export function MarketCalendarGuideView({ data, stocks }: { data: CalendarSeoData; stocks: ListedStock[] }) {
  return <section aria-labelledby="market-calendar-heading" className="mt-10 rounded-2xl border border-border bg-panel p-5">
    <JsonLd data={calendarJsonLd(data.releases)} />
    <h1 id="market-calendar-heading" className="font-display text-2xl font-semibold">{CALENDAR_HEADING}</h1>
    <p className="mt-3 max-w-3xl text-sm leading-6 text-muted">{CALENDAR_INTRO}</p>
    <div className="mt-8 grid gap-8 lg:grid-cols-2">
      {data.releases.length ? <Releases releases={data.releases} attribution={data.attribution} /> : null}
      {data.closures.length ? <Closures closures={data.closures} /> : null}
    </div>
    {stocks.length ? <StockLinks stocks={stocks} /> : null}
  </section>;
}

function Releases({ releases, attribution }: Pick<CalendarSeoData, "releases" | "attribution">) {
  return <div>
    <h2 className="font-display text-lg font-semibold">Official US releases in the next {RELEASE_WINDOW_DAYS} days</h2>
    <ul className="mt-4">
      {releases.map((event) => <li key={event.id} className="flex items-baseline justify-between gap-3 border-t border-border py-3 text-sm">
        <span className="min-w-0">
          <span className="font-medium">{event.title}</span>
          <span className="block text-xs text-muted">{event.agency}</span>
        </span>
        <span className="shrink-0 text-right tabular-nums text-muted">
          <time dateTime={event.dateEt}>{formatCivilDate(event.dateEt)}</time>
          <ReleaseTime event={event} />
        </span>
      </li>)}
    </ul>
    {attribution?.sources.length ? <p className="mt-3 text-xs leading-5 text-muted">
      Dates and times from {attribution.sources.map((source, index) => <span key={source.id}>
        {index > 0 ? ", " : null}<a className="underline underline-offset-4" href={source.url} rel="noopener noreferrer">{source.name}</a>
      </span>)}.
      {attribution.notices.length ? <span lang="en"> {attribution.notices.join(" ")}</span> : null}
    </p> : null}
  </div>;
}

/** The time the agency publishes; a customary time is its standing release time. */
function ReleaseTime({ event }: { event: MarketEvent }) {
  const clock = event.timeEt ? formatEtClock(event.timeEt) : undefined;
  if (!clock) return null;
  return <span className="block text-xs">{event.timeBasis === "customary" ? `${clock}, usual time` : clock}</span>;
}

function Closures({ closures }: { closures: UsEquityClosure[] }) {
  return <div>
    <h2 className="font-display text-lg font-semibold">NYSE holidays and early closes</h2>
    <ul className="mt-4">
      {closures.map((closure) => <li key={closure.date} className="flex items-baseline justify-between gap-3 border-t border-border py-3 text-sm">
        <span className="min-w-0">
          <span className="font-medium">{closure.name}</span>
          <span className="block text-xs text-muted">{closureDetail(closure)}</span>
        </span>
        <time className="shrink-0 tabular-nums text-muted" dateTime={closure.date}>{formatCivilDate(closure.date)}</time>
      </li>)}
    </ul>
  </div>;
}

function closureDetail(closure: UsEquityClosure) {
  const clock = closure.closeEt ? formatEtClock(closure.closeEt) : undefined;
  const detail = closure.kind === "full_close" ? "Market closed" : clock ? `Early close at ${clock}` : "Early close";
  return closure.provisional ? `${detail} (provisional)` : detail;
}

function StockLinks({ stocks }: { stocks: ListedStock[] }) {
  return <div className="mt-8">
    <h2 className="font-display text-lg font-semibold">Tokenized stocks on Oren</h2>
    <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
      <li><a className="underline underline-offset-4" href="/app/markets">All tokenized stocks</a></li>
      {stocks.map((stock) => <li key={stock.slug}>
        <a className="text-muted underline-offset-4 hover:text-foreground hover:underline" href={`/app/stocks/${encodeURIComponent(stock.slug)}`}>
          {stockLabel(stock.stock.name, stock.stock.ticker)}
        </a>
      </li>)}
    </ul>
  </div>;
}

export async function MarketCalendarGuide() {
  const [data, stocks] = await Promise.all([getCalendarSeoData(), getPopularStocks()]);
  return <MarketCalendarGuideView data={data} stocks={stocks.slice(0, STOCK_LINKS)} />;
}

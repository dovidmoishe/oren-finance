import type { MarketEvent, UsEquityClosure } from "@/types";
import { ORGANIZATION_ID, SITE_NAME, WEBSITE_ID, absoluteUrl } from "./seo";

// Search copy and pure helpers for the public US market calendar. No I/O.

export const CALENDAR_PATH = "/app/calendar";

export const CALENDAR_TITLE = "US market calendar: holidays, hours, FOMC and CPI";

export const CALENDAR_DESCRIPTION =
  "NYSE holidays, early closes and trading hours, with official US release dates for FOMC, CPI and the jobs report, next to tokenized stocks on Solana.";

export const CALENDAR_HEADING = "US market calendar";

export const CALENDAR_INTRO =
  "This calendar shows when the US stock market is open, with NYSE holidays, early closes and session hours. It also lists official US economic releases, such as FOMC decisions, CPI, the jobs report, GDP, PCE and weekly jobless claims, with the dates and times the agencies publish. Tokenized stocks can trade on Solana while the US cash session is closed.";

/** How far ahead the release list looks. */
export const RELEASE_WINDOW_DAYS = 30;

/** How far ahead the closure list looks. */
export const CLOSURE_WINDOW_DAYS = 365;

/** New York civil date, YYYY-MM-DD. */
export function newYorkDate(now: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addCivilDays(date: string, days: number) {
  const next = new Date(`${date}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

/** Scheduled or published releases in date and time order. Cancelled ones are left out. */
export function upcomingReleases(events: MarketEvent[]) {
  return events
    .filter((event) => event.status !== "cancelled")
    .sort((a, b) => a.dateEt.localeCompare(b.dateEt) || (a.timeEt ?? "").localeCompare(b.timeEt ?? "") || a.title.localeCompare(b.title));
}

/** Closures from `today` through the window, one per date, in order. */
export function upcomingClosures(closures: UsEquityClosure[], today: string, days = CLOSURE_WINDOW_DAYS) {
  const end = addCivilDays(today, days);
  const byDate = new Map(closures.filter((closure) => closure.date >= today && closure.date <= end).map((closure) => [closure.date, closure]));
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** "Fri, Dec 11, 2026" for a New York civil date. */
export function formatCivilDate(date: string) {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}

/** "8:30 AM ET" for a New York HH:mm wall clock. */
export function formatEtClock(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  if (hours === undefined || minutes === undefined || !Number.isFinite(hours) || !Number.isFinite(minutes)) return undefined;
  const period = hours >= 12 ? "PM" : "AM";
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${period} ET`;
}

/** The name a release has on the page and in its ItemList. */
export function releaseLabel(event: Pick<MarketEvent, "title" | "dateEt">) {
  return `${event.title}, ${formatCivilDate(event.dateEt)}`;
}

/** WebPage with its breadcrumb, plus the releases printed on the page when there are any. */
export function calendarJsonLd(releases: Pick<MarketEvent, "title" | "dateEt">[]) {
  const url = absoluteUrl(CALENDAR_PATH);
  const crumbs = [{ name: SITE_NAME, path: "/" }, { name: CALENDAR_HEADING, path: CALENDAR_PATH }];
  const list = releases.length === 0 ? [] : [{
    "@type": "ItemList",
    name: "Upcoming official US economic releases",
    itemListElement: releases.map((event, index) => ({ "@type": "ListItem", position: index + 1, name: releaseLabel(event) })),
  }];
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${url}#webpage`,
        url,
        name: CALENDAR_TITLE,
        description: CALENDAR_DESCRIPTION,
        inLanguage: "en",
        isPartOf: { "@id": WEBSITE_ID },
        publisher: { "@id": ORGANIZATION_ID },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: crumbs.map((crumb, index) => ({ "@type": "ListItem", position: index + 1, name: crumb.name, item: absoluteUrl(crumb.path) })),
      },
      ...list,
    ],
  };
}

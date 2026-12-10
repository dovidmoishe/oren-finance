import { ORGANIZATION_ID, SITE_NAME, WEBSITE_ID, absoluteUrl } from "./seo";

// Search copy, row types and pure helpers for the public US market calendar. No I/O.

export const CALENDAR_PATH = "/app/calendar";

export const CALENDAR_TITLE = "US market calendar: holidays, hours, FOMC and CPI";

export const CALENDAR_DESCRIPTION =
  "NYSE holidays, early closes and trading hours, with official US release dates for FOMC, CPI and the jobs report, next to tokenized stocks on Solana.";

/** English page name for the breadcrumb. The visible heading goes through `t()`. */
export const CALENDAR_HEADING = "US market calendar";

/** An official release as the guide prints it. Parsed from the API row, never cast. */
export type CalendarRelease = {
  id: string;
  title: string;
  agency: string;
  /** New York civil date, YYYY-MM-DD. */
  dateEt: string;
  /** New York wall clock, HH:mm, when the agency gives one. */
  timeEt: string | null;
  /** `customary` is the agency's standing release time rather than a published one. */
  timeBasis: "published" | "customary";
};

/** An NYSE holiday or early close as the guide prints it. */
export type CalendarClosure = {
  /** New York civil date, YYYY-MM-DD. */
  date: string;
  kind: "full_close" | "early_close";
  name: string;
  /** New York wall clock, HH:mm, for an early close. */
  closeEt: string | null;
  provisional: boolean;
};

/** The agencies the dates come from, and the notices their terms require unchanged. */
export type CalendarAttribution = {
  sources: { id: string; name: string; url: string }[];
  notices: string[];
};

const CIVIL_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const WALL_CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A real calendar date in YYYY-MM-DD form. "2026-02-30" fails the round trip. */
export function isCivilDate(value: string) {
  return CIVIL_DATE.test(value) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
}

/** A 24-hour HH:mm wall clock. */
export function isWallClock(value: string) {
  return WALL_CLOCK.test(value);
}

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

/** Releases in date, time and title order. */
export function upcomingReleases(events: CalendarRelease[]) {
  return [...events].sort((a, b) => a.dateEt.localeCompare(b.dateEt) || (a.timeEt ?? "").localeCompare(b.timeEt ?? "") || a.title.localeCompare(b.title));
}

/** Closures from `today` through the window, one per date, in order. */
export function upcomingClosures(closures: CalendarClosure[], today: string, days = CLOSURE_WINDOW_DAYS) {
  const end = addCivilDays(today, days);
  const byDate = new Map(closures.filter((closure) => closure.date >= today && closure.date <= end).map((closure) => [closure.date, closure]));
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** "Fri, Dec 11, 2026" (in `locale`) for a New York civil date that passed `isCivilDate`. */
export function formatCivilDate(date: string, locale = "en-US") {
  return new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}

/** "8:30 AM" (in `locale`) for a New York HH:mm wall clock that passed `isWallClock`. The caller adds "ET". */
export function formatWallClock(time: string, locale: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(new Date(Date.UTC(2000, 0, 1, hours, minutes)));
}

/** The English name a release has in its ItemList, matching the English metadata. */
export function releaseLabel(event: Pick<CalendarRelease, "title" | "dateEt">) {
  return `${event.title}, ${formatCivilDate(event.dateEt)}`;
}

/** WebPage with its breadcrumb, plus the releases printed on the page when there are any. */
export function calendarJsonLd(releases: Pick<CalendarRelease, "title" | "dateEt">[]) {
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

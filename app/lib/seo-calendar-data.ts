import "server-only";
import { cache } from "react";
import { serverApiBase } from "./seo-catalog";
import {
  RELEASE_WINDOW_DAYS,
  addCivilDays,
  isCivilDate,
  isWallClock,
  newYorkDate,
  upcomingClosures,
  upcomingReleases,
  type CalendarAttribution,
  type CalendarClosure,
  type CalendarRelease,
} from "./seo-calendar";

const CALENDAR_REVALIDATE_SECONDS = 60 * 60;
const CALENDAR_TIMEOUT_MS = 2_500;

export type CalendarSeoData = {
  /** New York date the lists start from. */
  today: string;
  releases: CalendarRelease[];
  attribution: CalendarAttribution | null;
  closures: CalendarClosure[];
};

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object";

/** An HH:mm clock, null when absent; undefined when the field holds something else. */
function parseClock(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  return typeof value === "string" && isWallClock(value) ? value : undefined;
}

/**
 * A release the page can print, or undefined to drop the row: cancelled releases,
 * missing text, and dates or times that are not real New York dates and clocks.
 */
export function parseRelease(value: unknown): CalendarRelease | undefined {
  if (!isRecord(value)) return undefined;
  const { id, title, agency, dateEt, status } = value;
  if (typeof id !== "string" || typeof title !== "string" || typeof agency !== "string") return undefined;
  if (typeof dateEt !== "string" || !isCivilDate(dateEt)) return undefined;
  if (status !== "scheduled" && status !== "released") return undefined;
  const timeEt = parseClock(value.timeEt);
  if (timeEt === undefined) return undefined;
  const timeBasis = value.timeBasis === "customary" ? "customary" : "published";
  return { id, title, agency, dateEt, timeEt, timeBasis };
}

/** A closure the page can print, or undefined to drop the row. */
export function parseClosure(value: unknown): CalendarClosure | undefined {
  if (!isRecord(value)) return undefined;
  const { date, kind, name } = value;
  if (typeof date !== "string" || !isCivilDate(date) || typeof name !== "string") return undefined;
  if (kind !== "full_close" && kind !== "early_close") return undefined;
  const closeEt = parseClock(value.closeEt);
  if (closeEt === undefined) return undefined;
  return { date, kind, name, closeEt, provisional: value.provisional === true };
}

function parseAttribution(value: unknown): CalendarAttribution | null {
  if (!isRecord(value) || !Array.isArray(value.sources) || !Array.isArray(value.notices)) return null;
  const sources = value.sources.flatMap((source: unknown) =>
    isRecord(source) && typeof source.id === "string" && typeof source.name === "string" && typeof source.url === "string"
      ? [{ id: source.id, name: source.name, url: source.url }]
      : []);
  const notices = value.notices.filter((notice): notice is string => typeof notice === "string");
  return { sources, notices };
}

function present<T>(value: T | undefined): value is T {
  return value !== undefined;
}

/** The parsed JSON body, or undefined when the API is missing, slow or answers with an error. */
async function getJson(path: string): Promise<unknown> {
  const base = serverApiBase();
  if (!base) return undefined;
  try {
    // Server-only SEO loader pattern (as in seo-catalog, seo-data): the services API client
    // builds on NEXT_PUBLIC_OREN_API_URL, which is relative ("/api") on the server, so
    // server rendering reaches the API through serverApiBase() with a cached fetch.
    const response = await fetch(`${base}${path}`, { next: { revalidate: CALENDAR_REVALIDATE_SECONDS }, signal: AbortSignal.timeout(CALENDAR_TIMEOUT_MS) });
    if (!response.ok) return undefined;
    return await response.json();
  } catch {
    // Documented fallback: the page renders its static copy without the lists.
    return undefined;
  }
}

async function getReleases(today: string) {
  const body = await getJson(`/calendar/events?from=${today}&to=${addCivilDays(today, RELEASE_WINDOW_DAYS)}`);
  if (!isRecord(body) || body.available === false || !Array.isArray(body.events)) return { releases: [], attribution: null };
  const releases = upcomingReleases(body.events.map(parseRelease).filter(present));
  return { releases, attribution: releases.length ? parseAttribution(body.attribution) : null };
}

async function getClosures(today: string) {
  const year = Number(today.slice(0, 4));
  // Next year can be outside the range the API publishes; that year is then skipped.
  const bodies = await Promise.all([year, year + 1].map((value) => getJson(`/markets/closures?year=${value}`)));
  const closures = bodies.flatMap((body) => (isRecord(body) && Array.isArray(body.closures) ? body.closures : []))
    .map(parseClosure)
    .filter(present);
  return upcomingClosures(closures, today);
}

/** Upcoming official releases and NYSE closures for the public calendar page. Never throws. */
export const getCalendarSeoData = cache(async (): Promise<CalendarSeoData> => {
  const today = newYorkDate(new Date());
  const [{ releases, attribution }, closures] = await Promise.all([getReleases(today), getClosures(today)]);
  return { today, releases, attribution, closures };
});

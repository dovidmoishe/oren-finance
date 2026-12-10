import "server-only";
import { cache } from "react";
import type { MarketEvent, OfficialAttribution, UsEquityClosure } from "@/types";
import { serverApiBase } from "./seo-catalog";
import { RELEASE_WINDOW_DAYS, addCivilDays, newYorkDate, upcomingClosures, upcomingReleases } from "./seo-calendar";

const CALENDAR_REVALIDATE_SECONDS = 60 * 60;
const CALENDAR_TIMEOUT_MS = 2_500;

export type CalendarSeoData = {
  /** New York date the lists start from. */
  today: string;
  releases: MarketEvent[];
  attribution: OfficialAttribution | null;
  closures: UsEquityClosure[];
};

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object";

/** Keeps the rows the page prints: an id, a title, an agency and a New York date. */
function toEvent(value: unknown): MarketEvent | undefined {
  if (!isRecord(value)) return undefined;
  const { id, title, agency, dateEt, timeEt, status } = value;
  if (typeof id !== "string" || typeof title !== "string" || typeof agency !== "string" || typeof dateEt !== "string") return undefined;
  if (timeEt !== null && typeof timeEt !== "string") return undefined;
  if (status !== "scheduled" && status !== "released" && status !== "cancelled") return undefined;
  // The remaining fields are not read here; the shape matches api/types/market-calendar.ts.
  return value as unknown as MarketEvent;
}

function toClosure(value: unknown): UsEquityClosure | undefined {
  if (!isRecord(value)) return undefined;
  const { date, kind, name, closeEt } = value;
  if (typeof date !== "string" || typeof name !== "string" || (kind !== "full_close" && kind !== "early_close")) return undefined;
  if (closeEt !== null && typeof closeEt !== "string") return undefined;
  // Checked above are the fields the page prints; the rest match api/types/market-calendar.ts.
  return value as unknown as UsEquityClosure;
}

function toAttribution(value: unknown): OfficialAttribution | null {
  if (!isRecord(value) || !Array.isArray(value.sources) || !Array.isArray(value.notices)) return null;
  const sources = value.sources.filter((source): source is OfficialAttribution["sources"][number] =>
    isRecord(source) && typeof source.name === "string" && typeof source.url === "string" && typeof source.id === "string");
  const notices = value.notices.filter((notice): notice is string => typeof notice === "string");
  return { sources, notices };
}

/** The parsed JSON body, or undefined when the API is missing, slow or answers with an error. */
async function getJson(path: string): Promise<unknown> {
  const base = serverApiBase();
  if (!base) return undefined;
  try {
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
  const releases = upcomingReleases(body.events.map(toEvent).filter((event): event is MarketEvent => Boolean(event)));
  return { releases, attribution: releases.length ? toAttribution(body.attribution) : null };
}

async function getClosures(today: string) {
  const year = Number(today.slice(0, 4));
  // Next year can be outside the range the API publishes; that year is then skipped.
  const bodies = await Promise.all([year, year + 1].map((value) => getJson(`/markets/closures?year=${value}`)));
  const closures = bodies.flatMap((body) => (isRecord(body) && Array.isArray(body.closures) ? body.closures : []))
    .map(toClosure)
    .filter((closure): closure is UsEquityClosure => Boolean(closure));
  return upcomingClosures(closures, today);
}

/** Upcoming official releases and NYSE closures for the public calendar page. Never throws. */
export const getCalendarSeoData = cache(async (): Promise<CalendarSeoData> => {
  const today = newYorkDate(new Date());
  const [{ releases, attribution }, closures] = await Promise.all([getReleases(today), getClosures(today)]);
  return { today, releases, attribution, closures };
});

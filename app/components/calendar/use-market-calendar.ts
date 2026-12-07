"use client";

import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { getMarketDayRecap, getMarketEvents, getUsMarketClosures, getUsMarketHours, getUsMarketSession } from "@/services/market-calendar-service";
import { eventsRange } from "./market-layer";

const SESSION_REFRESH_MS = 60_000;

const noSubscription = () => () => undefined;

/**
 * False during server rendering and hydration. The calendar's month, "today"
 * and time zone come from the viewer's clock, so they render after hydration.
 */
export function useHydrated() {
  return useSyncExternalStore(noSubscription, () => true, () => false);
}

function message(error: unknown) {
  return error instanceof Error && error.message ? error.message : "Unable to load the US market calendar";
}

const calendarKeys = {
  closures: (year: number) => ["market-calendar", "closures", year] as const,
  events: (from: string, to: string) => ["market-calendar", "events", from, to] as const,
  session: ["market-calendar", "session"] as const,
  hours: (date: string) => ["market-calendar", "hours", date] as const,
  recap: (date: string) => ["market-calendar", "recap", date] as const,
};

/**
 * Public US market data for one month: the year's closures, the month's
 * official releases, and the live session (refreshed each minute). Closures
 * and releases load independently; the first failure is reported.
 */
export function useMarketCalendar(month: string, today: string | undefined, enabled = true) {
  const year = Number(month.slice(0, 4));
  const range = eventsRange(month, today);
  const closures = useQuery({
    queryKey: calendarKeys.closures(year),
    queryFn: ({ signal }) => getUsMarketClosures(year, signal),
    // Holiday schedules change rarely.
    staleTime: 60 * 60_000,
    enabled,
  });
  const events = useQuery({
    queryKey: calendarKeys.events(range.from, range.to),
    queryFn: ({ signal }) => getMarketEvents(range.from, range.to, signal),
    // Release values land a few times a week.
    staleTime: 5 * 60_000,
    enabled,
  });
  // A failed refresh keeps the last session on screen; the pill never shows an error.
  const session = useQuery({
    queryKey: calendarKeys.session,
    queryFn: ({ signal }) => getUsMarketSession(signal),
    enabled,
    staleTime: 0,
    refetchInterval: SESSION_REFRESH_MS,
    refetchIntervalInBackground: true,
  });
  const failure = closures.error ?? events.error;
  return {
    closures: closures.data,
    events: events.data,
    error: failure ? message(failure) : undefined,
    isLoading: enabled && (closures.isPending || events.isPending),
    session: session.data,
    retry: () => {
      void closures.refetch();
      void events.refetch();
      void session.refetch();
    },
  };
}

/** Pre-market, regular and after-hours windows for the selected day. */
export function useMarketHours(date: string | undefined, enabled = true) {
  const hours = useQuery({
    queryKey: calendarKeys.hours(date ?? ""),
    queryFn: ({ signal }) => getUsMarketHours(date!, signal),
    staleTime: 60 * 60_000,
    // `date!` is safe: the query only runs with a date.
    enabled: enabled && Boolean(date),
  });
  return { hours: hours.data, failed: hours.isError, isLoading: enabled && Boolean(date) && hours.isPending };
}

/** What happened in US markets on the selected day. */
export function useMarketDayRecap(date: string | undefined, enabled = true) {
  const recap = useQuery({
    queryKey: calendarKeys.recap(date ?? ""),
    queryFn: ({ signal }) => getMarketDayRecap(date!, signal),
    staleTime: 2 * 60_000,
    // `date!` is safe: the query only runs with a date.
    enabled: enabled && Boolean(date),
  });
  return { recap: recap.data, failed: recap.isError, isLoading: enabled && Boolean(date) && recap.isPending };
}

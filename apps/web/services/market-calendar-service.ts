import { apiRequest } from "./api-client";
import type {
  MarketDayRecap,
  MarketEventsResponse,
  UsEquityClosuresResponse,
  UsEquityHours,
  UsEquitySessionResponse,
} from "@/types";

// Public, read-only routes. Callers cache them through TanStack Query
// (`useMarketCalendar`), which sets how long each stays fresh.

/** Whether the US cash session is open now, and when it next opens or closes. */
export function getUsMarketSession(signal?: AbortSignal) {
  return apiRequest<UsEquitySessionResponse>("/markets/session", { signal });
}

/** Pre-market, regular and after-hours windows for one New York date. */
export function getUsMarketHours(date: string, signal?: AbortSignal) {
  return apiRequest<UsEquityHours>("/markets/hours", { query: { date }, signal });
}

/** Full closes and 1:00 p.m. ET early closes for one year. */
export function getUsMarketClosures(year: number, signal?: AbortSignal) {
  return apiRequest<UsEquityClosuresResponse>("/markets/closures", { query: { year }, signal });
}

/** Official US macro releases whose New York date falls in [from, to]. */
export function getMarketEvents(from: string, to: string, signal?: AbortSignal) {
  return apiRequest<MarketEventsResponse>("/calendar/events", { query: { from, to }, signal });
}

/** Index moves, biggest movers, releases and same-day headlines for one New York date. */
export function getMarketDayRecap(date: string, signal?: AbortSignal) {
  return apiRequest<MarketDayRecap>(`/calendar/days/${date}`, { signal });
}

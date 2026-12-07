import { apiRequest } from "./api-client";

/**
 * Posts one visit-analytics event. `keepalive` lets it finish while the page
 * unloads; the caller ignores failures, since collection never blocks the page.
 */
export function sendGrowthEvent(body: Record<string, unknown>) {
  return apiRequest<unknown>("/growth/collect", { method: "POST", body, keepalive: true });
}

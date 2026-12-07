import { addDays } from "@/components/calendar/market-layer";
import type { MarketEvent, UsEquityClosure, UsEquityHours } from "@/types";

export const closures2026 = [
  { date: "2026-11-26", weekday: "Thu", kind: "full_close", name: "Thanksgiving Day", closeEt: null, closeUtc: null, source: "official", provisional: false },
  { date: "2026-11-27", weekday: "Fri", kind: "early_close", name: "Day after Thanksgiving", closeEt: "13:00", closeUtc: "2026-11-27T18:00:00.000Z", source: "official", provisional: false },
] as UsEquityClosure[];

/** A released October CPI print, overridable per test. */
export function release(overrides: Partial<Record<keyof MarketEvent, unknown>>): MarketEvent {
  return {
    id: overrides.id ?? overrides.kind,
    family: "macro",
    kind: "cpi",
    title: "Consumer Price Index (CPI)",
    country: "US",
    agencyId: "bls",
    agency: "U.S. Bureau of Labor Statistics",
    scheduledAt: "2026-11-10T13:30:00.000Z",
    dateEt: "2026-11-10",
    timeEt: "08:30",
    timePrecision: "datetime",
    timeBasis: "published",
    dateBasis: "published",
    status: "released",
    actual: 0.4,
    previous: 0.6,
    unit: "percent_change",
    unitLabel: "% change from prior month",
    actualText: "+0.4%",
    previousText: "+0.6%",
    referencePeriod: "2026-10",
    referenceLabel: "October 2026",
    sourceUrl: "https://www.bls.gov/schedule/news_release/cpi.htm",
    dataSourceUrl: "https://www.bls.gov/news.release/cpi.nr0.htm",
    retrievedAt: "2026-11-10T13:45:00.000Z",
    updatedAt: "2026-11-10T13:45:00.000Z",
    ...overrides,
  } as MarketEvent;
}

const window = (startUtc: string, endUtc: string) => ({ startEt: "", endEt: "", startUtc, endUtc });

/** A regular trading day, or an early close when closeUtc is earlier than 21:00 UTC. */
export function hours(date: string, closeUtc = `${date}T21:00:00.000Z`) {
  return {
    date,
    tradingDay: true,
    earlyClose: !closeUtc.endsWith("T21:00:00.000Z"),
    holidayName: null,
    closedReason: null,
    provisional: false,
    regularOpenUtc: `${date}T14:30:00.000Z`,
    regularCloseUtc: closeUtc,
    sessions: {
      preMarket: window(`${date}T09:00:00.000Z`, `${date}T14:30:00.000Z`),
      regular: window(`${date}T14:30:00.000Z`, closeUtc),
      afterHours: window(closeUtc, `${addDays(date, 1)}T01:00:00.000Z`),
    },
  } as unknown as UsEquityHours;
}

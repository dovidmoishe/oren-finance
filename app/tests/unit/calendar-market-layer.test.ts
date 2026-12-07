import { describe, expect, it } from "vitest";
import {
  NEW_YORK, addDays, calendarTimeZone, civilDate, eventsByDate, eventsRange, formatShortClock, isHighImpact,
  marketDays, monthDates, progressBetween, sessionShare, sharesNewYorkClock, weekdayOf,
} from "@/components/calendar/market-layer";
import { closures2026, release } from "./support/calendar-fixtures";

// Intl separates the clock from AM/PM with a narrow no-break space.
const plain = (text: string) => text.replace(/\s/g, " ");

describe("calendar market layer", () => {
  it("follows the civil calendar for month dates and weekdays", () => {
    expect(monthDates("2026-02")).toHaveLength(28);
    expect(monthDates("2028-02").at(-1)).toBe("2028-02-29");
    expect(monthDates("2026-11").slice(0, 2)).toEqual(["2026-11-01", "2026-11-02"]);
    expect(weekdayOf("2026-11-01")).toBe(0);
    expect(weekdayOf("2026-11-27")).toBe(5);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(civilDate("Pacific/Kiritimati", new Date("2026-11-27T12:00:00Z"))).toBe("2026-11-28");
    expect(civilDate("America/New_York", new Date("2026-11-28T03:00:00Z"))).toBe("2026-11-27");
  });

  it("groups a late Pacific trade with the next New York day in All and Market, but local dates in Portfolio", () => {
    const at = new Date("2026-11-09T22:00:00-08:00");
    const viewer = "America/Los_Angeles";
    for (const mode of ["all", "market"] as const) expect(civilDate(calendarTimeZone(mode, viewer), at)).toBe("2026-11-10");
    expect(civilDate(calendarTimeZone("portfolio", viewer), at)).toBe("2026-11-09");
  });

  it("marks weekends, full closes and early closes, and unknown without closures", () => {
    const days = marketDays(monthDates("2026-11"), closures2026)!;
    expect(days.get("2026-11-25")?.status).toBe("open");
    expect(days.get("2026-11-26")?.status).toBe("holiday");
    expect(days.get("2026-11-26")?.name).toBe("Thanksgiving Day");
    expect(days.get("2026-11-27")?.status).toBe("early_close");
    expect(days.get("2026-11-28")?.status).toBe("weekend");
    expect(marketDays(["2026-11-26"], undefined)).toBeUndefined();
  });

  it("gives a full day, a 1 p.m. early close, or nothing as session share", () => {
    const days = marketDays(monthDates("2026-11"), closures2026)!;
    expect(sessionShare(days.get("2026-11-25"))).toBe(1);
    expect(sessionShare(days.get("2026-11-27")).toFixed(3)).toBe((210 / 390).toFixed(3));
    expect(sessionShare(days.get("2026-11-26"))).toBe(0);
    expect(sessionShare(days.get("2026-11-28"))).toBe(0);
    expect(sessionShare(undefined)).toBe(0);
    expect(progressBetween("2026-11-27T16:15:00.000Z", "2026-11-27T14:30:00.000Z", "2026-11-27T18:00:00.000Z")).toBe(0.5);
    expect(progressBetween("2026-11-27T20:00:00.000Z", "2026-11-27T14:30:00.000Z", "2026-11-27T18:00:00.000Z")).toBe(1);
  });

  it("groups releases by New York date and counts only market movers as high impact", () => {
    const byDate = eventsByDate([
      release({ id: "claims", kind: "jobless_claims", dateEt: "2026-11-25", scheduledAt: "2026-11-25T13:30:00.000Z" }),
      release({ id: "gdp", kind: "gdp", dateEt: "2026-11-25", scheduledAt: "2026-11-25T13:30:00.000Z" }),
      release({ id: "pce", kind: "pce", dateEt: "2026-11-25", scheduledAt: "2026-11-25T15:00:00.000Z" }),
      release({ id: "cancelled", kind: "fomc_decision", dateEt: "2026-11-25", status: "cancelled" }),
    ]);
    expect(byDate.get("2026-11-25")?.map((event) => event.id)).toEqual(["gdp", "claims", "pce"]);
    expect((["fomc_decision", "cpi", "employment_situation", "pce", "gdp"] as const).map(isHighImpact)).toEqual([true, true, true, true, true]);
    expect((["ppi", "retail_sales", "jobless_claims"] as const).map(isHighImpact)).toEqual([false, false, false]);
  });

  it("loads two weeks of releases past the end of the current month only", () => {
    expect(eventsRange("2026-11", "2026-11-27")).toEqual({ from: "2026-11-01", to: "2026-12-11" });
    expect(eventsRange("2026-11", "2026-11-03")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(eventsRange("2026-10", "2026-11-27")).toEqual({ from: "2026-10-01", to: "2026-10-31" });
  });

  it("drops :00 on the hour and compares clocks with the viewer's zone", () => {
    expect(plain(formatShortClock("2026-11-27T18:00:00.000Z", "en-US", NEW_YORK))).toBe("1 PM");
    expect(plain(formatShortClock("2026-11-27T14:30:00.000Z", "en-US", NEW_YORK))).toBe("9:30 AM");
    expect(sharesNewYorkClock("2026-11-27T14:30:00.000Z", "America/Toronto")).toBe(true);
    expect(sharesNewYorkClock("2026-11-27T14:30:00.000Z", "Europe/London")).toBe(false);
  });
});

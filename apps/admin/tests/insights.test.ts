import { describe, expect, it } from "vitest";
import { funnelStages, lostConnections, returnRate, tradeTotals } from "../src/growth-model";
import { change, changeLabel, previousRange } from "../src/model";
import { daysSince, parseXCardReport, XCardReportShapeError } from "../src/x-cards-model";
import type { Slice } from "../src/types";

describe("period comparison", () => {
  it("compares against the same number of days ending the day before", () => {
    // Off by one here would double-count the first day or skip one.
    expect(previousRange("2026-12-06", "2026-12-19")).toEqual({
      from: "2026-11-22",
      to: "2026-12-05",
    });
    expect(previousRange("2026-03-01", "2026-03-01")).toEqual({
      from: "2026-02-28",
      to: "2026-02-28",
    });
  });
  it("leaves a change unknown when there is nothing to compare against", () => {
    expect(change(12, 10)).toBeCloseTo(0.2);
    expect(change(5, 10)).toBeCloseTo(-0.5);
    // A rise from zero, or an unknown side, is not "+∞%" or "0%".
    expect(change(4, 0)).toBeNull();
    expect(change(null, 10)).toBeNull();
    expect(change(10, undefined)).toBeNull();
    expect(changeLabel(0.004)).toBe("<1%");
    expect(changeLabel(-0.236)).toBe("24%");
  });
});

const slice: Slice = {
  key: "all",
  setupEvents: 148,
  setupSessions: 100,
  connections: 58,
  connectedAccounts: 40,
  activeConnections: 52,
  revokedGrants: 6,
  oauthRefused: 9,
  oauthFailed: 0,
  oauthExpired: 2,
  researchCalls: 91,
  researchAccounts: 32,
  repeatResearchAccounts: 14,
  mcpResearchActivation: { calls: 5, accounts: 0 },
  mcpStockContext: { calls: 213, accounts: 30 },
};

describe("growth", () => {
  it("measures each funnel step against the step before it", () => {
    const stages = funnelStages(slice);
    expect(stages.map((stage) => stage.value)).toEqual([100, 40, 30, 0]);
    expect(stages.map((stage) => stage.fromPrevious)).toEqual([null, 0.4, 0.75, 0]);
    // A step after an empty one has no rate, rather than a division by zero.
    expect(funnelStages({ ...slice, setupSessions: 0 })[1].fromPrevious).toBeNull();
  });
  it("lists only the ways connections were lost, largest first", () => {
    expect(lostConnections(slice)).toEqual([
      ["refused", 9],
      ["revoked later", 6],
      ["expired", 2],
    ]);
  });
  it("keeps an unmeasured return rate unknown instead of 0%", () => {
    expect(returnRate({ status: "exact", value: 12, retained: 12, denominator: 28 })).toBeCloseTo(12 / 28);
    expect(returnRate({ status: "unavailable", value: null, denominator: 0 })).toBeNull();
    expect(returnRate({ status: "exact", value: 0, retained: 0, denominator: 0 })).toBeNull();
  });
  it("adds both trade lanes before working out how many went through", () => {
    expect(
      tradeTotals({
        preparations: { browser: 23, delegated: 17, unlinkedBrowser: 4 },
        confirmed: { browser: 15, delegated: 12, unlinkedBrowser: 1 },
        uniqueActivatedAccounts: 14,
      }),
    ).toEqual({ prepared: 40, confirmed: 27, confirmRate: 27 / 40 });
  });
});

describe("X card report", () => {
  const wire = {
    days: 14,
    cards: 120,
    fromPosts: 90,
    fromInterests: 30,
    referred: 18,
    sharedCards: 44,
    postClicks: 30,
    shareClicks: 12,
    downloads: 9,
    linkCopies: 3,
    topReferrers: [{ id: "x", username: "someone", cards: 6 }],
    optOuts: { total: 3, inPeriod: 1 },
    baskets: { created: 7, fromOwnCard: 4, fromOthersCards: 3, requestedUsd: 175 },
    xCredits: { spentUsd: 12.5, loadedUsd: null },
  };
  it("parses the report and refuses a malformed one", () => {
    const report = parseXCardReport(wire);
    expect(report.sharedCards).toBe(44);
    expect(report.xCredits.loadedUsd).toBeNull();
    expect(report.topReferrers).toEqual([{ username: "someone", cards: 6 }]);
    expect(() => parseXCardReport({ ...wire, cards: "120" })).toThrow(XCardReportShapeError);
    expect(() => parseXCardReport({ ...wire, baskets: null })).toThrow(XCardReportShapeError);
  });
  it("asks for the days from the range start through today, within the API's bounds", () => {
    expect(daysSince("2026-12-06", "2026-12-19")).toBe(14);
    expect(daysSince("2026-12-19", "2026-12-19")).toBe(1);
    expect(daysSince("2024-01-01", "2026-12-19")).toBe(365);
  });
});

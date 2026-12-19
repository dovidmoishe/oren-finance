import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ActivityBars } from "../src/activity-bars";
import { agentActivity } from "../src/growth-model";
import { TrafficChart } from "../src/traffic-chart";
import type { Day, Slice } from "../src/types";

const day = (date: string, value: number | null, partial = false): Day =>
  value == null
    ? { day: date, status: "unavailable", value: null }
    : { day: date, status: partial ? "partial" : "exact", value };

describe("daily pageviews chart", () => {
  it("draws a column only for days with data, and marks partial days", () => {
    const html = renderToStaticMarkup(
      <TrafficChart
        days={[
          day("2026-11-01", 5),
          day("2026-11-02", null),
          day("2026-11-03", 7, true),
        ]}
        uniques={[{ day: "2026-11-01", value: 3 }]}
      />,
    );
    // A missing day must not draw as a zero-height column with a reading.
    expect(html.match(/<title>/g)).toHaveLength(2);
    expect(html).toContain("2026-11-01: 5 pageviews (exact)");
    expect(html).not.toContain("2026-11-02:");
    expect(html.match(/data-partial="true"/g)).toHaveLength(1);
    // Pageviews are counts, so the axis has no fractional ticks.
    expect(html).not.toMatch(/>\d+\.\d+</);
  });
});

const slice: Slice = {
  key: "all",
  setupEvents: 120,
  setupSessions: 50,
  connections: 45,
  connectedAccounts: 40,
  activeConnections: 40,
  revokedGrants: 0,
  oauthRefused: 0,
  oauthFailed: 0,
  oauthExpired: 0,
  researchCalls: 0,
  researchAccounts: 0,
  repeatResearchAccounts: 0,
  mcpResearchActivation: { calls: 9, accounts: 6 },
  mcpStockContext: { calls: 400, accounts: 60 },
};

describe("agent activity", () => {
  it("shows each count on its own, never as a rate from the step before", () => {
    // The API counts each stage separately, so a later stage can outnumber an
    // earlier one. A "made it" rate would invent a conversion above 100%.
    const html = renderToStaticMarkup(
      <ActivityBars
        stages={agentActivity(slice)}
      />,
    );
    expect(html).not.toContain("made it");
    expect(html).not.toMatch(/\d%</);
    // Bars are sized against the largest count: 60 fills its bar, 50 doesn't.
    expect(html).toContain("width:100%");
    expect(html).toMatch(/width:83\.3\d*%/);
  });
});

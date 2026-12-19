import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TrafficChart } from "../src/traffic-chart";
import type { Day } from "../src/types";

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

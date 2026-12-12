import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  pageFilterParams,
  parsePageReport,
  PageReportShapeError,
  type PageReport,
} from "../src/pages-model";
import { PageFilterBar, PageTables } from "../src/pages-report";

const wire = {
  timezone: "Africa/Lagos",
  channel: "search",
  group: "path",
  match: "/app/stocks/*",
  channelOptions: ["search", "social", "ai", "other", "direct"],
  routes: ["/app/stocks/*", "/changelog/*"],
  pages: {
    rows: [
      { key: "/app/stocks/aapl", pageviews: 40, visits: 31, visitors: 30 },
      { key: "/app/stocks/tsla", pageviews: 12, visits: 9, visitors: 9 },
    ],
    total: { pageviews: 55, visits: 42, visitors: 41 },
    otherPages: 1,
  },
  landings: {
    rows: [{ key: "/app/stocks/aapl", pageviews: 50, visits: 28, visitors: 27 }],
    total: { pageviews: 50, visits: 28, visitors: 27 },
    otherPages: 0,
  },
  channels: [
    { channel: "search", visits: 120 },
    { channel: "social", visits: 300 },
    { channel: "ai", visits: 4 },
    { channel: "other", visits: 18 },
    { channel: "direct", visits: 410 },
  ],
  splitFrom: "2026-11-25",
};

describe("page report", () => {
  it("parses the report and refuses a malformed one", () => {
    const report = parsePageReport(wire);
    expect(report.pages.rows[0]).toEqual({
      key: "/app/stocks/aapl",
      pageviews: 40,
      visits: 31,
      visitors: 30,
    });
    expect(report.channel).toBe("search");
    expect(report.splitFrom).toBe("2026-11-25");
    expect(() =>
      parsePageReport({ ...wire, pages: { ...wire.pages, rows: [{ key: 1 }] } }),
    ).toThrow(PageReportShapeError);
    expect(() => parsePageReport({ ...wire, channel: "email" })).toThrow(
      PageReportShapeError,
    );
    expect(() => parsePageReport(null)).toThrow(PageReportShapeError);
  });

  it("sends only the filters that differ from the defaults", () => {
    expect(pageFilterParams({ channel: "all", group: "path", match: "" })).toBe(
      "",
    );
    expect(
      pageFilterParams({
        channel: "search",
        group: "route",
        match: "/app/stocks/*",
      }),
    ).toBe("&channel=search&group=route&match=%2Fapp%2Fstocks%2F*");
  });

  it("shows top pages and landing pages for search visits", () => {
    const html = renderToStaticMarkup(
      <PageTables report={parsePageReport(wire)} />,
    );
    expect(html).toContain("Top pages");
    expect(html).toContain("Pages seen in visits from search");
    expect(html).toContain("/app/stocks/aapl");
    expect(html).toContain("/app/stocks/tsla");
    expect(html).toContain(">40<");
    expect(html).toContain("Landing pages");
    expect(html).toContain("First page of visits from search");
    expect(html).toContain(">28<");
    expect(html).toContain("1 more page is not listed.");
    expect(html).toContain("count from Wed, 25 Nov 2026.");
  });

  it("explains when the dates predate landing page data", () => {
    const report: PageReport = {
      ...parsePageReport(wire),
      channel: "all",
      splitFrom: null,
      landings: {
        rows: [],
        total: { pageviews: 0, visits: 0, visitors: 0 },
        otherPages: 0,
      },
    };
    const html = renderToStaticMarkup(<PageTables report={report} />);
    expect(html).toContain("Pages by pageviews");
    expect(html).toContain("No landing page data for these dates yet.");
    expect(html).toContain("Visitors are daily unique visitors added up");
  });

  it("says from when routes count a visit to two of their pages once", () => {
    const route: PageReport = {
      ...parsePageReport(wire),
      channel: "all",
      group: "route",
    };
    expect(renderToStaticMarkup(<PageTables report={route} />)).toContain(
      "Routes count each visit once from Wed, 25 Nov 2026. Before that, one visit to two of a route&#x27;s pages counts twice.",
    );
    expect(
      renderToStaticMarkup(
        <PageTables report={{ ...route, splitFrom: null }} />,
      ),
    ).toContain("so one visit to two of its pages counts twice.");
    expect(
      renderToStaticMarkup(
        <PageTables report={{ ...route, group: "path" }} />,
      ),
    ).not.toContain("Routes count each visit once");
  });

  it("offers every source with its visits and the known routes", () => {
    const html = renderToStaticMarkup(
      <PageFilterBar
        filters={{ channel: "search", group: "route", match: "" }}
        report={parsePageReport(wire)}
        onChange={() => undefined}
      />,
    );
    expect(html).toContain("All sources");
    expect(html).toContain("AI assistants");
    expect(html).toMatch(/aria-pressed="true"[^>]*>Search<span[^>]*>120/);
    expect(html).toMatch(/aria-pressed="true"[^>]*>By route/);
    expect(html).toContain('<option value="/app/stocks/*">/app/stocks/*</option>');
  });
});

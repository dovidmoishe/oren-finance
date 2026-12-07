import { describe, expect, it } from "vitest";
import { briefingParts, citableNews, metricSources, opposingViews, type ResearchOpinion } from "@/lib/company-research";
import type { CompanyMetricView, StockResearch } from "@/types";

const archive = "https://www.sec.gov/Archives/edgar/data/1045810/";
const view = (author: string, stance: string, action?: string) => ({ author, stance, action, url: `https://example.com/${author}` }) as unknown as ResearchOpinion;

describe("research panel helpers", () => {
  it("contrasts a bullish view with a bearish one from another writer, skipping exits", () => {
    const { bullish, bearish } = opposingViews([
      view("Ann", "BULLISH", "exit"), view("Bo", "BULLISH", "ADD"), view("bo", "BEARISH"), view("Cy", "BEARISH", "EXIT"), view("Di", "BEARISH", "TRIM"),
    ]);
    expect(bullish?.author).toBe("Bo");
    expect(bearish?.author).toBe("Di");
    expect(opposingViews(undefined)).toEqual({ bullish: undefined, bearish: undefined });
  });

  it("cites only https news with a real date, three at most", () => {
    type News = NonNullable<StockResearch["news"]["data"]>;
    const item = (url: string | undefined, publishedAt = "2026-11-01") => ({ headline: url ?? "none", url, publishedAt });
    const news = [item("http://plain.example"), item(undefined), item("https://a.example", "not a date"), item("https://b.example"), item("https://c.example"), item("https://d.example"), item("https://e.example")] as unknown as News;
    expect(citableNews(news).map((entry) => entry.url)).toEqual(["https://b.example", "https://c.example", "https://d.example"]);
    expect(citableNews(undefined)).toEqual([]);
  });

  it("links only SEC archive URLs in a briefing and keeps other labels as text", () => {
    expect(briefingParts(`Revenue rose [10-Q](${archive}a.htm) and [blog](https://example.com) said so.`)).toEqual([
      { kind: "text", text: "Revenue rose " },
      { kind: "link", label: "10-Q", url: `${archive}a.htm` },
      { kind: "text", text: " and " },
      { kind: "text", text: "blog" },
      { kind: "text", text: " said so." },
    ]);
  });

  it("keeps the newest filing per source and drops non-SEC citations", () => {
    const metric = {
      citation: { sourceUrl: `${archive}q3.htm`, form: "10-Q", filed: "2026-10-30" },
      inputCitations: [
        { sourceUrl: `${archive}q3.htm`, form: "10-Q", filed: "2026-11-02" },
        { sourceUrl: `${archive}k.htm`, form: "10-K", filed: "2026-02-20" },
        { sourceUrl: "https://example.com/x", form: "8-K", filed: "2026-12-01" },
      ],
    } as unknown as CompanyMetricView;
    expect(metricSources(metric).map((source) => [source.form, source.filed])).toEqual([["10-Q", "2026-11-02"], ["10-K", "2026-02-20"]]);
    expect(metricSources(undefined)).toEqual([]);
  });
});

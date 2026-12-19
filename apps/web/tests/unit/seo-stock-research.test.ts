import { expect, it } from "vitest";
import { alternateNames, descriptionSentence, listedTokenSymbols, stockAtAGlance } from "@/lib/seo-stock-facts";
import { parseSeoStockAnalysis, parseSeoStockNews, stockResearchAnswer } from "@/lib/seo-stock-research";
import { relatedStockLinks } from "@/lib/seo-related-links";

it("keeps ticker and token symbols while dropping issuer labels and internal aliases", () => {
  const symbols = listedTokenSymbols({
    ticker: "COIN",
    symbols: ["Coinx", "Ondo", "xStock", "PreStocks", "Coinon"],
    variants: [{ symbol: "COINx" }, { symbol: "Backpack Securities" }],
  });
  expect(symbols).toEqual(["Coinx", "Coinon", "COIN"]);
  expect(alternateNames({
    id: "take-two-interactive",
    name: "Take-Two Interactive",
    ticker: "TTWO",
    aliases: ["take-two-interactive", "xstock-take-two", "Take-Two", "Take-Two Games",
      "Xs7ZdzSHLU9ftNJsii5fCeJhoRWSC32SQGzGQtePxNu", "pre-pren1fvf", "PreStocks"],
  }, [], "Take-Two Interactive")).toEqual(["Take-Two", "Take-Two Games"]);
});

it("keeps the pre-listing type when the catalog calls it an equity and omits missing facts", () => {
  const base = { name: "Example", category: "equity", variantCount: 0, issuers: [], tokenSymbols: [] };
  expect(stockAtAGlance({ ...base, id: "pre-example" })).toEqual([{ label: "Asset type", value: "Pre-listing" }]);
  expect(stockAtAGlance({ ...base, id: "example", sectorId: "healthCare", variantCount: 2 })).toEqual([
    { label: "Asset type", value: "stock" },
    { label: "Sector", value: "health care" },
    { label: "Tokenized versions", value: "2" },
  ]);
});

const recent = "2026-12-18T20:56:00.000Z";

it("uses dated numerical signals for the requested asset without repeating entry advice", () => {
  const body = {
    assetId: "ibm",
    signals: { calculatedAt: recent, momentum30d: 13.326801 },
    technicalBrief: { regime: "uptrend" },
    summary: "A more cautious buy is near $264.",
  };
  const analysis = parseSeoStockAnalysis(body, "ibm");
  expect(analysis && stockResearchAnswer("IBM", analysis)).toBe(
    "On December 18, 2026, Oren's analysis showed IBM in an uptrend, with 30-day momentum of +13.33%.",
  );
  expect(stockResearchAnswer("COIN", { calculatedAt: recent, regime: "downtrend", momentum: -30.92 })).toBe(
    "On December 18, 2026, Oren's analysis showed COIN in a downtrend, with 30-day momentum of -30.92%.",
  );
  expect(stockResearchAnswer("IBM", { calculatedAt: recent, regime: undefined, momentum: 13.33 })).toContain(
    "30-day momentum of +13.33% for IBM",
  );
  expect(parseSeoStockAnalysis(body, "meta")).toBeUndefined();
  const withoutHistory = parseSeoStockAnalysis({ ...body, signals: { calculatedAt: recent, momentum30d: 0 } }, "ibm");
  expect(withoutHistory && stockResearchAnswer("IBM", withoutHistory)).not.toContain("0.00%");
  expect(parseSeoStockAnalysis({ ...body, signals: { calculatedAt: "yesterday", momentum30d: 10 } }, "ibm")).toBeUndefined();
});

it("drops unsafe or disallowed headlines and keeps the three newest distinct articles", () => {
  const item = (headline: string, id: string, publishedAt = recent) => ({ headline, url: `https://news.example/${id}`, publishedAt });
  const items = [
    item("Older news", "old", "2026-12-15T00:00:00.000Z"),
    item("IBM report", "report"),
    item("IBM report", "duplicate", "2026-12-16T00:00:00.000Z"),
    item("Another IBM article", "article", "2026-12-17T00:00:00.000Z"),
    item("Most recent headline", "newest", "2026-12-19T00:00:00.000Z"),
    item("IBM live coverage", "live"),
    item("IBM real-time prices", "time"),
    item("IBM prices via Tokens.xyz", "provider"),
    { ...item("Invalid target", "bad"), url: "javascript:alert(1)" },
    item("Invalid date", "invalid-date", "2026-99-01"),
  ];
  expect(parseSeoStockNews({ assetId: "ibm", items }, "ibm").map(({ title }) => title)).toEqual([
    "Most recent headline", "IBM report", "Another IBM article",
  ]);
  expect(parseSeoStockNews({ assetId: "meta", items }, "ibm")).toEqual([]);
  expect(descriptionSentence("IBM publishes real‑time data.")).toBeUndefined();
});

it("spreads fallback links across the catalog and prefers sector and pre-listing peers", () => {
  const catalog = Array.from({ length: 24 }, (_, index) => ({
    id: `company-${index}`,
    ticker: `CO${index}`,
    name: `Company ${index}`,
    priceUsd: 20,
    volumeUsd: 1000 - index,
  }));
  const links = catalog.map((page) => relatedStockLinks(page, catalog, 4).map(({ id }) => id));
  expect(new Set(links.map((ids) => [...ids].sort().join(","))).size).toBeGreaterThanOrEqual(20);
  expect(links[0].filter((id) => links[1].includes(id))).toHaveLength(0);
  expect(new Set(links.flat())).toEqual(new Set(catalog.map(({ id }) => id)));
  expect(relatedStockLinks(catalog[0], [...catalog].reverse(), 4).map(({ id }) => id)).toEqual(links[0]);

  const sector = [
    { ...catalog[0], sectorId: "financials" },
    { ...catalog[20], sectorId: "financials" },
  ];
  expect(relatedStockLinks(catalog[0], [...catalog.slice(1, 20), ...sector], 1)[0]?.id).toBe(sector[1].id);

  const preListings = [
    { id: "pre-pren1fvf", ticker: "ANTHROPIC", name: "Anthropic", priceUsd: 20 },
    { id: "pre-preabcd", ticker: "OPENAI", name: "OpenAI", priceUsd: 20 },
  ];
  expect(relatedStockLinks(preListings[0], [...catalog, ...preListings]).map(({ href }) => href)).toEqual([
    "/app/stocks/openai",
  ]);
});

it("omits the xStock tracker-certificate boilerplate from the company description", () => {
  expect(descriptionSentence("AMD xStock (AMDx) is a tracker certificate issued as a freely transferable token on selected blockchains.")).toBeUndefined();
});

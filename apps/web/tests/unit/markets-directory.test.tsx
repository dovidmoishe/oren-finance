// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { PopularStockList } from "@/components/seo/popular-stocks";
import { StockDirectory } from "@/components/seo/stock-directory";
import type { ListedStock } from "@/lib/seo";
import { loadNextConfig } from "./support/next-config";

const stocks: ListedStock[] = [
  { slug: "tesla", stock: { id: "tesla", ticker: "TSLA", name: "Tesla", liquidityUsd: 4_000_000, volumeUsd: 2_000_000 } },
  { slug: "invesco-qqq", stock: { id: "invesco-qqq", ticker: "QQQ", name: "Invesco QQQ", category: "etf", liquidityUsd: 800_000, volumeUsd: 100_000 } },
  { slug: "roundhill-memory-etf", stock: { id: "roundhill-memory-etf", ticker: "DRAM", name: "Roundhill Memory ETF", liquidityUsd: 200_000 } },
  { slug: "spacex", stock: { id: "spacex", ticker: "SPCX", name: "SpaceX", logo: "https://api.example/logos/prestocks/spacex.png", liquidityUsd: 10_000_000, volumeUsd: 9_000_000 } },
  { slug: "anduril", stock: { id: "pre-prestj4y", ticker: "ANDURIL", name: "Anduril", liquidityUsd: 300_000 } },
  { slug: "wendy-s", stock: { id: "wendy-s", ticker: "WEN", name: "Wendy's", liquidityUsd: 90_000, volumeUsd: 11_000 } },
];

it("the markets directory server-renders a link for every indexable stock", () => {
  render(<StockDirectory stocks={stocks} />);
  const links = screen.getAllByRole("link");
  const hrefs = links.map((link) => link.getAttribute("href"));
  expect(hrefs).toEqual([
    "/app/stocks/tesla",
    "/app/stocks/wendy-s",
    "/app/stocks/invesco-qqq",
    "/app/stocks/roundhill-memory-etf",
    "/app/stocks/anduril",
    "/app/stocks/spacex",
  ]);
  expect(hrefs.some((href) => href?.includes("stock-") || href?.includes("pre-") || href?.includes("solana-"))).toBe(false);
  expect(screen.getByRole("heading", { name: "Stocks" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "ETFs" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Pre-IPO" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "What is a tokenized stock?" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Who can buy a tokenized stock?" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "How are prices shown?" })).toBeInTheDocument();
  expect(screen.getByText(/0\.5% platform fee/)).toBeInTheDocument();
  expect(document.body.textContent).not.toMatch(/\blive\b/i);
  const jsonLd = document.querySelector("script[type='application/ld+json']")?.textContent ?? "";
  expect(jsonLd).toContain("\"@type\":\"ItemList\"");
  expect(jsonLd).toContain("\"@type\":\"FAQPage\"");
  expect(jsonLd).toContain("https://oren.finance/app/stocks/tesla");
  expect(jsonLd).toContain("https://oren.finance/app/stocks/wendy-s");
});

it("the home page block renders the popular names as links", () => {
  render(<PopularStockList stocks={stocks.slice(0, 3)} />);
  expect(screen.getByRole("heading", { name: "Popular tokenized stocks" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Tesla (TSLA)" })).toHaveAttribute("href", "/app/stocks/tesla");
  expect(screen.getByRole("link", { name: "Invesco QQQ (QQQ)" })).toHaveAttribute("href", "/app/stocks/invesco-qqq");
  expect(screen.getAllByRole("link")).toHaveLength(3);
});

it("the cheesecake typo redirects permanently to the corrected slug", async () => {
  const config = await loadNextConfig({ NODE_ENV: "production" });
  const redirects = await config.redirects!();
  expect(redirects).toEqual(expect.arrayContaining([
    { source: "/app/stocks/cheescake-factory", destination: "/app/stocks/cheesecake-factory", permanent: true },
    { source: "/stocks/cheescake-factory", destination: "/app/stocks/cheesecake-factory", permanent: true },
  ]));
});

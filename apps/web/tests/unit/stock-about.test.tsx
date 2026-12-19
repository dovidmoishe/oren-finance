// @vitest-environment jsdom
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "./support/render";
import { expect, it, vi } from "vitest";
import { StockAbout, StockRelated } from "@/components/seo/stock-about";
import type { StockDetail } from "@/types";

vi.mock("next/link", () => ({ default: ({ children, href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { children: ReactNode }) => <a href={String(href)} {...props}>{children}</a> }));

const detail = {
  assetId: "nvidia",
  ticker: "NVDA",
  name: "NVIDIA (Backpack Securities)",
  priceUsd: 131.25,
  change24hPct: -2.74,
  volume24hUsd: 1000,
  liquidityUsd: 20_000,
  marketData: { source: "Tokens.xyz", retrievedAt: "2026-12-07T13:49:28.709Z" },
  platformFeeBps: 50,
  symbols: ["NVDAx", "NVDA"],
  aliases: ["NVIDIA Corporation"],
  description: "NVIDIA Corp. designs graphics processors. More text stays off the page.",
  variants: [{ mint: "mint", symbol: "NVDA", name: "NVIDIA - Backpack Securities", issuer: "Backpack Securities", tradable: true }],
} satisfies StockDetail;

it("the about copy keeps the retrieval time and leaves out the provider and live wording", () => {
  renderWithProviders(<StockAbout stock={{ id: "nvidia", ticker: "NVDA", name: detail.name, detail }} />);
  expect(screen.getByRole("heading", { name: "About tokenized NVIDIA" })).toBeInTheDocument();
  expect(screen.getByText(/Market data retrieved/)).toBeInTheDocument();
  const text = document.body.textContent ?? "";
  expect(text).not.toMatch(/Tokens/);
  expect(text).not.toMatch(/\blive\b/i);
  expect(text).toMatch(/Prices on this page refresh regularly/);
  expect(screen.getByText(/NVIDIA Corporation \(NVDA\)/)).toBeVisible();
  expect(screen.getByText("NVDAx and NVDA", { selector: "dd" })).toBeVisible();
  expect(text).toMatch(/NVIDIA Corp\. designs graphics processors\./);
  expect(text).not.toMatch(/More text stays off the page/);
  expect(text).not.toMatch(/NVIDIA \(Backpack Securities\) \(NVDA\)/);
  expect(text).toMatch(/Can I buy NVIDIA with USDC or SOL on Oren/);
  expect(text).toMatch(/0\.5% platform fee/);
  expect(text).not.toMatch(/free|no SOL needed/i);
  const jsonLd = document.querySelector("script[type='application/ld+json']")?.textContent ?? "";
  expect(jsonLd).toMatch(/Can I buy NVIDIA with USDC or SOL on Oren/);
  expect(jsonLd).toMatch(/0\.5% platform fee/);
  expect(jsonLd).not.toMatch(/Tokens|\blive\b/i);
});

it("uses the catalog legal name, description, symbols and alternate names", () => {
  renderWithProviders(<StockAbout stock={{
    id: "roundhill-memory-etf",
    ticker: "DRAM",
    name: "Roundhill Memory ETF",
    detail: {
      ...detail,
      assetId: "roundhill-memory-etf",
      ticker: "DRAM",
      name: "Roundhill Memory ETF",
      category: "etf",
      symbols: ["DRAM"],
      aliases: ["Roundhill Long DRAM ETF", "DRAM"],
      description: "The fund holds memory and semiconductor companies. A later sentence is not the about line.",
      variants: [{ mint: "dram", symbol: "DRAM", name: "Roundhill Memory ETF - Backpack Securities", issuer: "Backpack Securities", tradable: true }],
    },
  }} />);
  const text = document.body.textContent ?? "";
  expect(screen.getByText("ETF", { selector: "dd" })).toBeVisible();
  expect(text).toMatch(/Also called Roundhill Long DRAM ETF/);
  expect(text).toMatch(/The fund holds memory and semiconductor companies\./);
  expect(text).not.toMatch(/A later sentence/);
  expect(text).not.toMatch(/Tokens\.xyz|\blive\b/i);
});

it("links related stocks and the markets page from the server block, never a redirect or a noindex page", () => {
  renderWithProviders(<StockRelated catalog={[
    { id: "nvidia", ticker: "NVDA", name: "NVIDIA", category: "equity", sectorId: "informationTechnology", liquidityUsd: 7_000_000, volumeUsd: 9_000_000 },
    { id: "stock-nvdadupe", ticker: "NVDA", name: "NVIDIA", category: "equity", liquidityUsd: 9_000, priceUsd: 130, volumeUsd: 99_000_000 },
    { id: "apple", ticker: "AAPL", name: "Apple", category: "equity", sectorId: "informationTechnology", liquidityUsd: 2_000_000, volumeUsd: 400_000 },
    { id: "tesla", ticker: "TSLA", name: "Tesla", category: "equity", sectorId: "consumerDiscretionary", liquidityUsd: 4_000_000, volumeUsd: 3_000_000 },
    { id: "stock-cfdp5ssu", ticker: "DELL", name: "Dell Technologies", category: "equity", sectorId: "informationTechnology", liquidityUsd: 54_000, priceUsd: 140 },
    { id: "stock-ztay65fc", ticker: "STOCK-ZTAY65FC", name: "stock-ztay65fc", priceUsd: 379, volumeUsd: 50_000_000 },
    { id: "booking", ticker: "BKNG", name: "Booking", category: "equity", volumeUsd: 70_000_000 },
  ]} stock={{ id: "nvidia", ticker: "NVDA", name: "NVIDIA", detail: { ...detail, sectorId: "informationTechnology" } }} />);
  expect(screen.getByRole("heading", { name: "Related tokenized stocks" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Apple (AAPL)" })).toHaveAttribute("href", "/app/stocks/apple");
  expect(screen.getByRole("link", { name: "Tesla (TSLA)" })).toHaveAttribute("href", "/app/stocks/tesla");
  // A generated id links to its readable canonical slug, not the code that redirects.
  expect(screen.getByRole("link", { name: "Dell Technologies (DELL)" })).toHaveAttribute("href", "/app/stocks/dell-technologies");
  expect(screen.getByRole("link", { name: "All markets" })).toHaveAttribute("href", "/app/markets");
  const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
  expect(hrefs).toEqual(["/app/stocks/apple", "/app/stocks/dell-technologies", "/app/stocks/tesla", "/app/markets"]);
});

it("a duplicate listing does not link back to its own canonical page", () => {
  const catalog = [
    { id: "nvidia", ticker: "NVDA", name: "NVIDIA", category: "equity", liquidityUsd: 7_000_000, volumeUsd: 9_000_000 },
    { id: "stock-nvdadupe", ticker: "NVDA", name: "NVIDIA", category: "equity", liquidityUsd: 9_000, priceUsd: 130 },
    { id: "apple", ticker: "AAPL", name: "Apple", category: "equity", liquidityUsd: 2_000_000, volumeUsd: 400_000 },
  ];
  renderWithProviders(<StockRelated catalog={catalog} stock={{ id: "stock-nvdadupe", ticker: "NVDA", name: "NVIDIA", detail: { ...detail, assetId: "stock-nvdadupe", liquidityUsd: 9_000 } }} />);
  const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
  expect(hrefs).toEqual(["/app/stocks/apple", "/app/markets"]);
});


it("shows a dated headline and publishes the same research answer in the FAQ and structured data", () => {
  const date = "2026-12-18T20:56:00.000Z";
  renderWithProviders(<StockAbout
    stock={{ id: "nvidia", ticker: "NVDA", name: detail.name, detail }}
    analysis={{ calculatedAt: date, regime: "downtrend", momentum: -4.5 }}
    news={[{ title: "NVIDIA announces new chips", url: "https://news.example/nvidia", publishedAt: date }]}
  />);
  expect(screen.getByRole("link", { name: "NVIDIA announces new chips" })).toHaveAttribute("href", "https://news.example/nvidia");
  expect(screen.getByText("December 18, 2026", { selector: "time" })).toHaveAttribute("datetime", date);
  const question = "What does Oren's research show about NVDA?";
  const heading = screen.getByRole("heading", { name: question });
  expect(heading).toBeVisible();
  const structuredData = document.querySelector("script[type='application/ld+json']")?.textContent;
  const faq = JSON.parse(structuredData ?? "{}")["@graph"][1].mainEntity;
  expect(faq).toContainEqual({
    "@type": "Question",
    name: question,
    acceptedAnswer: { "@type": "Answer", text: heading.nextElementSibling?.textContent },
  });
});

it("keeps a pre-listing catalog ID and issuer label out of its names, symbol facts and FAQ", () => {
  renderWithProviders(<StockAbout stock={{
    id: "pre-pren1fvf",
    ticker: "ANTHROPIC",
    name: "Anthropic",
    detail: {
      ...detail,
      assetId: "pre-pren1fvf",
      ticker: "ANTHROPIC",
      name: "Anthropic",
      aliases: ["pre-pren1fvf", "anthropic", "Anthropic PreStocks", "Anthropic PBC"],
      symbols: ["PreStocks", "ANTHROPIC"],
      variants: [],
    },
  }} />);
  expect(screen.getByRole("heading", { name: "About Anthropic" })).toBeVisible();
  expect(screen.getByText("Also called Anthropic PBC.")).toBeVisible();
  expect(screen.getByText("ANTHROPIC", { selector: "dd" })).toBeVisible();
  const question = screen.getByRole("heading", { name: /Which token symbols/ });
  expect(question.nextElementSibling).toHaveTextContent("ANTHROPIC");
  expect(screen.queryByText(/pre-pren1fvf|PreStocks/)).not.toBeInTheDocument();
});

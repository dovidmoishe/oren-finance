import type { AnchorHTMLAttributes, ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { StockAbout } from "@/components/seo/stock-about";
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
  variants: [{ mint: "mint", symbol: "NVDA", name: "NVIDIA - Backpack Securities", issuer: "Backpack Securities", tradable: true }],
} satisfies StockDetail;

it("the about copy keeps the retrieval time and leaves out the provider and live wording", () => {
  render(<StockAbout catalog={[]} stock={{ id: "nvidia", ticker: "NVDA", name: detail.name, detail }} />);
  expect(screen.getByRole("heading", { name: "About tokenized NVIDIA" })).toBeInTheDocument();
  expect(screen.getByText(/Market data retrieved/)).toBeInTheDocument();
  const text = document.body.textContent ?? "";
  expect(text).not.toMatch(/Tokens/);
  expect(text).not.toMatch(/\blive\b/i);
  expect(text).toMatch(/Prices on this page refresh regularly/);
  expect(text).not.toMatch(/NVIDIA \(Backpack Securities\) \(NVDA\)/);
});

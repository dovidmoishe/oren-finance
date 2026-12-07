import "server-only";
import type { StockDetail } from "@/types";
import { mapStockDetail } from "@/services/market-service";
import { cache } from "react";
import { indexedStocks, type CatalogStock, type SeoStock } from "./seo";

const STOCK_REVALIDATE_SECONDS = 60 * 60;
const SITEMAP_REVALIDATE_SECONDS = 6 * 60 * 60;
const PAGE_LIMIT = 50; // the API's maximum page size
const MAX_PAGES = 40;

/**
 * Where server code reaches the API. CI builds with a relative /api that only the browser
 * can resolve, so it gets undefined, skips these reads and falls back to generic metadata;
 * PR previews reach their own stack's API on its private alias.
 */
export function serverApiBase() {
  // Server-only and read at runtime: the API's address on a private network, for stacks
  // whose public API URL is relative.
  const internal = process.env.OREN_SERVER_API_URL?.replace(/\/+$/, "");
  if (internal && /^https?:\/\//.test(internal)) return internal;
  const configured = process.env.NEXT_PUBLIC_OREN_API_URL?.replace(/\/+$/, "");
  if (configured && /^https?:\/\//.test(configured)) return configured;
  // PR previews build with a relative /api (Caddy routes it for browsers). On the server,
  // the stack's API answers on its edge-network alias, pr-<number>-api.
  const pr = process.env.NEXT_PUBLIC_PREVIEW_PR_NUMBER;
  if (process.env.NEXT_PUBLIC_DEPLOYMENT_ENV === "preview" && pr && /^\d{1,6}$/.test(pr)) return `http://pr-${pr}-api:3000/api`;
  // Local dev uses a relative /api that Next rewrites to this proxy; server fetches need it absolute.
  const devProxy = process.env.NODE_ENV === "development" ? process.env.OREN_DEV_API_PROXY_URL?.replace(/\/+$/, "") : undefined;
  return devProxy && /^https?:\/\//.test(devProxy) ? devProxy : undefined;
}

function toSeoStock(value: unknown): CatalogStock | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { id, ticker, name, category, liquidity } = value as Record<string, unknown>;
  if (typeof id !== "string" || typeof ticker !== "string" || typeof name !== "string" || !id || !ticker || !name) return undefined;
  return {
    id,
    ticker,
    name,
    ...(typeof category === "string" ? { category } : {}),
    ...(typeof liquidity === "number" && Number.isFinite(liquidity) ? { liquidityUsd: liquidity } : {}),
  };
}

/** null when the catalog has no such asset; undefined when the API could not answer. */
export const getSeoStock = cache(async (assetId: string): Promise<(SeoStock & { detail: StockDetail }) | null | undefined> => {
  const base = serverApiBase();
  if (!base) return undefined;
  try {
    const response = await fetch(`${base}/stocks/${encodeURIComponent(assetId)}`, {
      next: { revalidate: STOCK_REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(2_500),
    });
    if (response.status === 404) return null;
    if (!response.ok) return undefined;
    const data = await response.json();
    const identity = toSeoStock(data);
    return identity ? { ...identity, detail: mapStockDetail(data) } : undefined;
  } catch {
    return undefined;
  }
});

async function getStocksPage(base: string, page: number) {
  const response = await fetch(`${base}/stocks?page=${page}&limit=${PAGE_LIMIT}`, {
    next: { revalidate: SITEMAP_REVALIDATE_SECONDS },
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`stocks page ${page} returned ${response.status}`);
  const body = (await response.json()) as { items?: unknown[]; pagination?: { totalPages?: number } };
  return {
    stocks: (body.items ?? []).map(toSeoStock).filter((stock): stock is SeoStock => Boolean(stock)),
    totalPages: Number(body.pagination?.totalPages) || 1,
  };
}

/** Every catalog stock, or the pages that answered. Empty when the API is unreachable. */
export const getSeoCatalog = cache(async (): Promise<CatalogStock[]> => {
  const base = serverApiBase();
  if (!base) return [];
  try {
    const first = await getStocksPage(base, 1);
    const pages = Math.min(first.totalPages, MAX_PAGES);
    const rest = await Promise.allSettled(Array.from({ length: pages - 1 }, (_, index) => getStocksPage(base, index + 2)));
    return [...first.stocks, ...rest.flatMap((result) => (result.status === "fulfilled" ? result.value.stocks : []))];
  } catch {
    return [];
  }
});

/** Ids of the stocks that belong in search: one per ticker, with a real market. */
export async function getSeoStockIds(): Promise<string[]> {
  return indexedStocks(await getSeoCatalog()).map((stock) => stock.id);
}

export async function getDirectoryPage(page: number) {
  const base = serverApiBase();
  if (!base) return undefined;
  try {
    return await getStocksPage(base, page);
  } catch {
    return undefined;
  }
}

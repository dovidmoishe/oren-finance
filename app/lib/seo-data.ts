import "server-only";
import type { StockDetail } from "@/types";
import { mapStockDetail } from "@/services/market-service";
import { cache } from "react";
import type { SeoStock } from "./seo";

const STOCK_REVALIDATE_SECONDS = 60 * 60;
const SITEMAP_REVALIDATE_SECONDS = 6 * 60 * 60;
const PAGE_LIMIT = 50; // the API's maximum page size
const MAX_PAGES = 40;

/**
 * Previews and CI build with a relative /api that only the browser can resolve,
 * so they skip these reads and fall back to generic metadata.
 */
export function serverApiBase() {
  const configured = process.env.NEXT_PUBLIC_OREN_API_URL?.replace(/\/+$/, "");
  if (configured && /^https?:\/\//.test(configured)) return configured;
  // Local dev uses a relative /api that Next rewrites to this proxy; server fetches need it absolute.
  const devProxy = process.env.NODE_ENV === "development" ? process.env.OREN_DEV_API_PROXY_URL?.replace(/\/+$/, "") : undefined;
  return devProxy && /^https?:\/\//.test(devProxy) ? devProxy : undefined;
}

function toSeoStock(value: unknown): SeoStock | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { id, ticker, name, category } = value as Record<string, unknown>;
  if (typeof id !== "string" || typeof ticker !== "string" || typeof name !== "string" || !id || !ticker || !name) return undefined;
  return { id, ticker, name, ...(typeof category === "string" ? { category } : {}) };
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

/** Every catalog asset id, or the pages that answered. Empty when the API is unreachable. */
export async function getSeoStockIds(): Promise<string[]> {
  const base = serverApiBase();
  if (!base) return [];
  try {
    const first = await getStocksPage(base, 1);
    const pages = Math.min(first.totalPages, MAX_PAGES);
    const rest = await Promise.allSettled(Array.from({ length: pages - 1 }, (_, index) => getStocksPage(base, index + 2)));
    return [...first.stocks, ...rest.flatMap((result) => (result.status === "fulfilled" ? result.value.stocks : []))].map(stock => stock.id);
  } catch {
    return [];
  }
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

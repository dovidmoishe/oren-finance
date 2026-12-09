import "server-only";
import type { StockDetail } from "@/types";
import { mapStockDetail } from "@/services/market-service";
import { cache } from "react";
import { canonicalStockIds, indexedStocks, type CatalogStock, type SeoStock } from "./seo";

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
  const { id, ticker, name, category, liquidity, price, priceUsd, volume24h, volume24hUsd, sectorId } = value as Record<string, unknown>;
  if (typeof id !== "string" || typeof ticker !== "string" || typeof name !== "string" || !id || !ticker || !name) return undefined;
  const quoted = typeof priceUsd === "number" ? priceUsd : price;
  const volume = typeof volume24hUsd === "number" ? volume24hUsd : volume24h;
  return {
    id,
    ticker,
    name,
    ...(typeof category === "string" ? { category } : {}),
    ...(typeof liquidity === "number" && Number.isFinite(liquidity) ? { liquidityUsd: liquidity } : {}),
    ...(typeof quoted === "number" && Number.isFinite(quoted) && quoted > 0 ? { priceUsd: quoted } : {}),
    ...(typeof volume === "number" && Number.isFinite(volume) ? { volumeUsd: volume } : {}),
    ...(typeof sectorId === "string" && sectorId ? { sectorId } : {}),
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

const RESOLVE_CONCURRENCY = 6;

async function mapPool<T, R>(items: readonly T[], limit: number, run: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      const item = items[index];
      if (item === undefined) continue;
      results[index] = await run(item, index);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Ids the sitemap should list. Each indexed catalog row is read the way the stock
 * page reads it (the detail endpoint). Only an id that page would canonicalize to
 * itself is kept, so a mint address whose page points at another slug is replaced
 * by that slug.
 */
export async function getSeoStockIds(): Promise<string[]> {
  const catalog = await getSeoCatalog();
  const indexed = indexedStocks(catalog);
  const resolved = await mapPool(indexed, RESOLVE_CONCURRENCY, async (stock) => {
    const detail = await getSeoStock(stock.id);
    if (!detail) return undefined;
    return {
      id: detail.id,
      ticker: detail.ticker,
      name: detail.name,
      ...(detail.category ? { category: detail.category } : {}),
      ...(typeof detail.detail.priceUsd === "number" && detail.detail.priceUsd > 0 ? { priceUsd: detail.detail.priceUsd } : {}),
      liquidityUsd: detail.detail.liquidityUsd,
    } satisfies CatalogStock;
  });
  const byId = new Map(indexed.map((stock, index) => [stock.id, resolved[index]]));
  return canonicalStockIds(catalog, (stock) => byId.get(stock.id));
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

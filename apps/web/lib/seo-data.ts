import "server-only";
import type { StockDetail } from "@/types";
import { mapStockDetail } from "@/services/market-service";
import { cache } from "react";
import { popularStocks } from "./seo-directory";
import { fetchSeoCatalog, serverApiBase, toSeoStock } from "./seo-catalog";
import { parseSeoStockAnalysis, parseSeoStockNews } from "./seo-stock-research";
import { catalogIdForSlug } from "./seo-slug";
import { indexedStocks, listedStocks, type CatalogStock, type ListedStock, type SeoStock } from "./seo";

const STOCK_REVALIDATE_SECONDS = 60 * 60;
const SITEMAP_REVALIDATE_SECONDS = 6 * 60 * 60;

export { serverApiBase };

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

async function fetchStockResearch(base: string, id: string, endpoint: "analysis" | "news"): Promise<unknown> {
  try {
    const response = await fetch(`${base}/stocks/${encodeURIComponent(id)}/${endpoint}`, {
      next: { revalidate: STOCK_REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(1_500),
    });
    return response.ok ? await response.json() : undefined;
  } catch {
    return undefined;
  }
}

export const getSeoStockResearch = cache(async (id: string) => {
  const base = serverApiBase();
  const [analysis, news] = base ? await Promise.all([
    fetchStockResearch(base, id, "analysis"),
    fetchStockResearch(base, id, "news"),
  ]) : [];
  return { analysis: parseSeoStockAnalysis(analysis, id), news: parseSeoStockNews(news, id) };
});

/** Every catalog stock, or the pages that answered. Empty when the API is unreachable. */
export const getSeoCatalog = cache(async (): Promise<CatalogStock[]> => fetchSeoCatalog({ next: { revalidate: SITEMAP_REVALIDATE_SECONDS } }));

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
 * The stock page and its metadata, resolving a public slug back to the catalog id.
 * A direct read of the requested slug runs beside the catalog. A second read happens
 * only when the slug is an alias the first read does not know.
 */
export const getSeoStockPage = cache(async (assetId: string) => {
  const [catalog, direct] = await Promise.all([getSeoCatalog(), getSeoStock(assetId)]);
  const catalogId = catalogIdForSlug(assetId, catalog);
  if (direct && (catalogId === assetId || direct.id === catalogId)) return { catalog, stock: direct };
  if (catalogId === assetId) return { catalog, stock: direct };
  return { catalog, stock: await getSeoStock(catalogId) };
});

/**
 * Pages the sitemap and the markets directory should list. Each indexed catalog row
 * is read the way the stock page reads it. A mint whose page points at another slug
 * is replaced by that slug. A raw code with no company name is left out.
 */
export const getIndexableStocks = cache(async (): Promise<ListedStock[]> => {
  const catalog = await getSeoCatalog();
  const indexed = indexedStocks(catalog);
  const resolved = await mapPool(indexed, RESOLVE_CONCURRENCY, async (stock) => {
    const detail = await getSeoStock(stock.id);
    if (!detail) return undefined;
    const volumeUsd = typeof detail.detail.volume24hUsd === "number" ? detail.detail.volume24hUsd : stock.volumeUsd;
    const logo = detail.detail.logoUrl ?? stock.logo;
    return {
      id: detail.id,
      ticker: detail.ticker,
      name: detail.name,
      ...(detail.category ? { category: detail.category } : {}),
      ...(typeof detail.detail.priceUsd === "number" && detail.detail.priceUsd > 0 ? { priceUsd: detail.detail.priceUsd } : {}),
      ...(typeof detail.detail.liquidityUsd === "number" ? { liquidityUsd: detail.detail.liquidityUsd } : {}),
      ...(typeof volumeUsd === "number" ? { volumeUsd } : {}),
      ...(logo ? { logo } : {}),
    } satisfies CatalogStock;
  });
  const byId = new Map(indexed.map((stock, index) => [stock.id, resolved[index]]));
  return listedStocks(catalog, (stock) => byId.get(stock.id));
});

/** Ids the sitemap should list. Same set as the markets directory. */
export async function getSeoStockIds(): Promise<string[]> {
  return (await getIndexableStocks()).map((stock) => stock.slug);
}

/** Busiest indexable names for the home page. Uses the catalog list, not one detail call per stock. */
export const getPopularStocks = cache(async (): Promise<ListedStock[]> => {
  return popularStocks(listedStocks(await getSeoCatalog(), () => undefined));
});

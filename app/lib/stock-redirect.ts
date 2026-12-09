import { stockIndexing, type CatalogStock } from "./seo";
import { isRawCode, redirectStockSlug } from "./seo-slug";

// Old stock urls used the catalog id: stock-cfdp5ssu, pre-prestj4y. The stock page
// canonicalizes them to the company slug. This module finds that target from the
// catalog alone, so proxy.ts can send a real 308 before any page renders.

const STOCK_PATH = /^\/app\/stocks\/([^/]+)(\/.*)?$/;

/** Cheap test on the path, so proxy.ts skips the catalog for readable slugs. */
export function looksLikeOldStockPath(pathname: string): boolean {
  const id = oldStockId(pathname);
  return id !== undefined && isRawCode(id);
}

function oldStockId(pathname: string): string | undefined {
  const segment = STOCK_PATH.exec(pathname)?.[1];
  if (!segment) return undefined;
  try {
    return decodeURIComponent(segment);
  } catch {
    return undefined;
  }
}

/**
 * The path to redirect to, or undefined to let the request through. The target is what the
 * stock page itself would pick: the canonical slug of the catalog row. Readable slugs,
 * unknown ids, and codes that have no company name (a mint address) are left alone.
 * A subpath such as /opengraph-image moves with the slug.
 */
export function oldStockRedirectPath(pathname: string, catalog: readonly CatalogStock[]): string | undefined {
  const match = STOCK_PATH.exec(pathname);
  const id = oldStockId(pathname);
  if (!match || !id || !isRawCode(id)) return undefined;
  const row = catalog.find((entry) => entry.id === id);
  if (!row) return undefined;
  const target = redirectStockSlug(id, stockIndexing(row, [...catalog]).canonicalId);
  if (!target || isRawCode(target)) return undefined;
  return `/app/stocks/${encodeURIComponent(target)}${match[2] ?? ""}`;
}

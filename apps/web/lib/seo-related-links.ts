import { listedStocks, stockIndexing, type CatalogStock } from "./seo";
import { relatedStocks } from "./seo-related";
import { stockLabel } from "./seo-stock";

export type RelatedStockLink = { id: string; href: string; label: string };

type RelatedPage = CatalogStock & { issuers?: string[] };

/**
 * Up to eight links from a stock page to other stock pages. Only pages that name
 * themselves as canonical are linked, so no link lands on a redirect or a noindex
 * duplicate, and the current page (under any of its slugs or tickers) is left out.
 */
export function relatedStockLinks(page: RelatedPage, catalog: CatalogStock[], count = 8): RelatedStockLink[] {
  const own = stockIndexing(page, catalog).canonicalId;
  const row = catalog.find((stock) => stock.id === page.id);
  const ticker = (row?.ticker ?? page.ticker).trim().toUpperCase();
  const listed = listedStocks(catalog, () => undefined).filter(
    (entry) => entry.stock.id === page.id || (entry.slug !== own && entry.stock.ticker.trim().toUpperCase() !== ticker),
  );
  const slugs = new Map(listed.map((entry) => [entry.stock.id, entry.slug]));
  const context = {
    ...page,
    logo: page.logo ?? row?.logo,
    category: page.category ?? row?.category,
    sectorId: page.sectorId ?? row?.sectorId,
  };
  return relatedStocks(context, listed.map((entry) => entry.stock), count).flatMap((other) => {
    const slug = slugs.get(other.id);
    return slug ? [{ id: other.id, href: `/app/stocks/${encodeURIComponent(slug)}`, label: stockLabel(other.name, other.ticker) }] : [];
  });
}

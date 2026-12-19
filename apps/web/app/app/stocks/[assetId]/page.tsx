import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { StockAbout, StockRelated } from "@/components/seo/stock-about";
import { StockDetail } from "@/components/stock";
import { PRIVATE_ROBOTS, pageMetadata, stockIndexing, stockSeo } from "@/lib/seo";
import { getSeoStockPage, getSeoStockResearch } from "@/lib/seo-data";
import { redirectStockSlug } from "@/lib/seo-slug";
import { STOCK_FALLBACK_DESCRIPTION, stockDisplayName } from "@/lib/seo-stock";

export async function generateMetadata({ params }: PageProps<"/app/stocks/[assetId]">): Promise<Metadata> {
  const { assetId } = await params;
  const { stock, catalog } = await getSeoStockPage(assetId);
  if (stock === null) notFound();
  // Keep the page indexable when the catalog is briefly unavailable; only the copy is generic.
  // This segment's opengraph-image.tsx supplies the card. Leaving images unset lets that file win.
  if (!stock) return pageMetadata({ title: "Tokenized stock", description: STOCK_FALLBACK_DESCRIPTION, image: "segment" });
  // The canonical uses the public slug, so /app/stocks/TSLA points at /app/stocks/tesla, a
  // generated id points at the company name, and a second listing points at the deeper one.
  const decision = stockIndexing({ ...stock, liquidityUsd: stock.detail.liquidityUsd }, catalog);
  const robots = redirectStockSlug(assetId, decision.canonicalId) ? PRIVATE_ROBOTS : decision.robots;
  return pageMetadata({ ...stockSeo(stock), path: stockSeo({ ...stock, id: decision.canonicalId }).path, robots, image: "segment" });
}

export default async function StockPage({ params }: PageProps<"/app/stocks/[assetId]">) {
  const { assetId } = await params;
  const { stock, catalog } = await getSeoStockPage(assetId);
  if (stock === null) notFound();
  if (stock) {
    const { canonicalId } = stockIndexing({ ...stock, liquidityUsd: stock.detail.liquidityUsd }, catalog);
    const target = redirectStockSlug(assetId, canonicalId);
    if (target) permanentRedirect(`/app/stocks/${encodeURIComponent(target)}`);
  }
  const detail = stock?.detail;
  const research = stock ? await getSeoStockResearch(stock.id) : undefined;
  const about = stock ? <StockAbout stock={stock} {...research} /> : undefined;
  const related = stock && detail ? <StockRelated stock={stock} catalog={catalog} /> : undefined;
  // Quotes, charts and portfolio matching use the catalog id. The route keeps the public slug.
  const catalogId = stock?.id ?? assetId;
  return <StockDetail about={about} related={related} key={catalogId} assetId={catalogId} viewId={assetId} initialStock={detail} initialTitle={stock ? stockDisplayName(stock.name) : undefined} />;
}

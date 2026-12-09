import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StockAbout, StockRelated } from "@/components/seo/stock-about";
import { StockDetail } from "@/components/stock";
import { pageMetadata, stockIndexing, stockSeo } from "@/lib/seo";
import { getSeoCatalog, getSeoStock } from "@/lib/seo-data";
import { STOCK_FALLBACK_DESCRIPTION, stockDisplayName } from "@/lib/seo-stock";

export async function generateMetadata({ params }: PageProps<"/app/stocks/[assetId]">): Promise<Metadata> {
  const { assetId } = await params;
  const [stock, catalog] = await Promise.all([getSeoStock(assetId), getSeoCatalog()]);
  if (stock === null) notFound();
  // Keep the page indexable when the catalog is briefly unavailable; only the copy is generic.
  // This segment's opengraph-image.tsx supplies the card. Leaving images unset lets that file win.
  if (!stock) return pageMetadata({ title: "Tokenized stock", description: STOCK_FALLBACK_DESCRIPTION, image: "segment" });
  // The canonical uses the catalog id, so /app/stocks/TSLA points at /app/stocks/tesla, and a
  // second listing of the same ticker points at the deeper one.
  const { canonicalId, robots } = stockIndexing({ ...stock, liquidityUsd: stock.detail.liquidityUsd }, catalog);
  return pageMetadata({ ...stockSeo(stock), path: stockSeo({ ...stock, id: canonicalId }).path, robots, image: "segment" });
}

export default async function StockPage({ params }: PageProps<"/app/stocks/[assetId]">) {
  const { assetId } = await params;
  // Both reads hit the API on a cold cache, so run them side by side rather than one after the other.
  const [stock, catalog] = await Promise.all([getSeoStock(assetId), getSeoCatalog()]);
  if (stock === null) notFound();
  const detail = stock?.detail;
  const about = stock && detail ? <StockAbout stock={stock} /> : undefined;
  const related = stock && detail ? <StockRelated stock={stock} catalog={catalog} /> : undefined;
  return <StockDetail about={about} related={related} key={assetId} assetId={assetId} initialStock={detail} initialTitle={stock ? stockDisplayName(stock.name) : undefined} />;
}

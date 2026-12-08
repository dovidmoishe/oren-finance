import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StockAbout } from "@/components/seo/stock-about";
import { StockDetail } from "@/components/stock";
import { pageMetadata, stockIndexing, stockSeo } from "@/lib/seo";
import { getSeoCatalog, getSeoStock } from "@/lib/seo-data";

export async function generateMetadata({ params }: PageProps<"/app/stocks/[assetId]">): Promise<Metadata> {
  const { assetId } = await params;
  const [stock, catalog] = await Promise.all([getSeoStock(assetId), getSeoCatalog()]);
  if (stock === null) notFound();
  // Keep the page indexable when the catalog is briefly unavailable; only the copy is generic.
  if (!stock) return pageMetadata({ title: "Tokenized stock", description: "Live price, chart, liquidity and AI research for a tokenized stock on Solana." });
  // The canonical uses the catalog id, so /app/stocks/TSLA points at /app/stocks/tesla, and a
  // second listing of the same ticker points at the deeper one.
  const { canonicalId, robots } = stockIndexing({ ...stock, liquidityUsd: stock.detail.liquidityUsd }, catalog);
  return pageMetadata({ ...stockSeo(stock), path: stockSeo({ ...stock, id: canonicalId }).path, robots });
}

export default async function StockPage({ params }: PageProps<"/app/stocks/[assetId]">) {
  const { assetId } = await params;
  // Both reads hit the API on a cold cache, so run them side by side rather than one after the other.
  const [stock, catalog] = await Promise.all([getSeoStock(assetId), getSeoCatalog()]);
  if (stock === null) notFound();
  const detail = stock?.detail;
  const about = stock && detail ? <StockAbout stock={stock} catalog={catalog} /> : undefined;
  return <StockDetail about={about} key={assetId} assetId={assetId} initialStock={detail} initialTitle={stock ? `${stock.name} (${stock.ticker})` : undefined} />;
}

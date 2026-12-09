import { notFound } from "next/navigation";
import { getSeoStockPage } from "@/lib/seo-data";
import { renderStockCard, STOCK_OG_SIZE } from "@/lib/stock-og";
import { stockDisplayName, stockLabel } from "@/lib/seo-stock";

export const size = STOCK_OG_SIZE;
export const contentType = "image/png";

type StockImageProps = { params: Promise<{ assetId: string }> };

/**
 * Per-stock alt. A static alt export would be the same sentence on every company.
 * It never 404s: `next build` calls it while collecting page data with an id the
 * API does not know, and a 404 here fails the whole release build. An unknown
 * stock still 404s below, when its image is requested.
 */
export async function generateImageMetadata({ params }: StockImageProps) {
  const { assetId } = await params;
  const { stock } = await getSeoStockPage(assetId);
  const label = stock ? stockLabel(stock.name, stock.ticker) : "Tokenized stock";
  return [{ id: "card", alt: `${label}. Research on Oren`, size: STOCK_OG_SIZE, contentType }];
}

export default async function Image({ params }: StockImageProps) {
  const { assetId } = await params;
  const { stock } = await getSeoStockPage(assetId);
  if (stock === null) notFound();
  return renderStockCard({
    name: stock ? stockDisplayName(stock.name) : "Tokenized stock",
    ticker: stock?.ticker,
  });
}

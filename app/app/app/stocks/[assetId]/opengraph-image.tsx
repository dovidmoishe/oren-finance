import { notFound } from "next/navigation";
import { getSeoStock } from "@/lib/seo-data";
import { renderStockCard, STOCK_OG_SIZE } from "@/lib/stock-og";
import { stockDisplayName, stockLabel } from "@/lib/seo-stock";

export const size = STOCK_OG_SIZE;
export const contentType = "image/png";

type StockImageProps = { params: Promise<{ assetId: string }> };

/**
 * Per-stock alt. A static alt export would be the same sentence on every company.
 * Never calls notFound(): Next probes this with a placeholder id at build time,
 * so an unknown id gets the generic alt and Image handles the 404 per request.
 */
export async function generateImageMetadata({ params }: StockImageProps) {
  const { assetId } = await params;
  const stock = await getSeoStock(assetId);
  const label = stock ? stockLabel(stock.name, stock.ticker) : "Tokenized stock";
  return [{ id: "card", alt: `${label}. Research on Oren`, size: STOCK_OG_SIZE, contentType }];
}

export default async function Image({ params }: StockImageProps) {
  const { assetId } = await params;
  const stock = await getSeoStock(assetId);
  if (stock === null) notFound();
  return renderStockCard({
    name: stock ? stockDisplayName(stock.name) : "Tokenized stock",
    ticker: stock?.ticker,
  });
}

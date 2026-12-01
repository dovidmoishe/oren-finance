import type { Metadata } from "next";
import { StockDetail } from "@/components/stock";
import { PRIVATE_ROBOTS, pageMetadata, stockSeo } from "@/lib/seo";
import { getSeoStock } from "@/lib/seo-data";

export async function generateMetadata({ params }: PageProps<"/app/stocks/[assetId]">): Promise<Metadata> {
  const { assetId } = await params;
  const stock = await getSeoStock(assetId);
  if (stock === null) return { title: "Stock not found", robots: PRIVATE_ROBOTS };
  // Keep the page indexable when the catalog is briefly unavailable; only the copy is generic.
  if (!stock) return pageMetadata({ title: "Tokenized stock", description: "Live price, chart, liquidity and AI research for a tokenized stock on Solana." });
  // The canonical uses the catalog id, so /app/stocks/TSLA points at /app/stocks/tesla.
  return pageMetadata(stockSeo(stock));
}

export default async function StockPage({ params }: PageProps<"/app/stocks/[assetId]">) {
  const { assetId } = await params;

  const stock = await getSeoStock(assetId);
  const detail = stock?.detail;
  // Token details are rendered on the server so search engines can read them; the page shows them under "About".
  const about = detail && detail.variants.length > 0 ? <>
    <h2 className="font-display text-lg font-medium">{detail.name} tokens on Solana</h2>
    {detail.variants.map(variant => <div key={variant.mint} className="border-t border-border pt-3">
      <p className="font-medium">{variant.name} ({variant.symbol})</p>
      {variant.issuer && variant.issuer !== variant.symbol && <p className="text-sm text-muted">Issuer listed by the catalog: {variant.issuer}</p>}
      {variant.name?.endsWith(" - Backpack Securities") && <a className="text-sm text-brand-text underline" href="https://support.backpack.exchange/backpack-securities/stock-trading-hours-and-fees">Backpack Securities trading hours and fees</a>}
      <p className="mt-1 break-all text-sm">Solana mint: <a className="font-mono text-brand-text underline" href={`https://explorer.solana.com/address/${encodeURIComponent(variant.mint)}`}>{variant.mint}</a></p>
    </div>)}
    {typeof detail.liquidityUsd === "number" && detail.marketData?.retrievedAt && Number.isFinite(Date.parse(detail.marketData.retrievedAt)) &&
      <p className="text-sm text-muted">Catalog liquidity: {new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(detail.liquidityUsd)} · {detail.marketData.source} · <time dateTime={detail.marketData.retrievedAt}>{new Date(detail.marketData.retrievedAt).toUTCString()}</time></p>}
  </> : undefined;
  return <StockDetail about={about} key={assetId} assetId={assetId} initialTitle={stock ? `${stock.name} (${stock.ticker})` : undefined} />;
}

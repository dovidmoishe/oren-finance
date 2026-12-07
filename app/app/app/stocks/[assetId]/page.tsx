import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/seo/json-ld";
import { StockDetail } from "@/components/stock";
import { formatCompactCurrency, formatCurrency, formatPercent } from "@/components/ui/utils";
import { indexedStocks, pageMetadata, relatedStocks, stockFaq, stockIndexing, stockJsonLd, stockSeo, variantIssuer } from "@/lib/seo";
import { getSeoCatalog, getSeoStock } from "@/lib/seo-data";
import type { StockDetail as StockDetailData } from "@/types";

export async function generateMetadata({ params }: PageProps<"/app/stocks/[assetId]">): Promise<Metadata> {
  const { assetId } = await params;
  const stock = await getSeoStock(assetId);
  if (stock === null) notFound();
  // Keep the page indexable when the catalog is briefly unavailable; only the copy is generic.
  if (!stock) return pageMetadata({ title: "Tokenized stock", description: "Live price, chart, liquidity and AI research for a tokenized stock on Solana." });
  // The canonical uses the catalog id, so /app/stocks/TSLA points at /app/stocks/tesla, and a
  // second listing of the same ticker points at the deeper one.
  const { canonicalId, robots } = stockIndexing({ ...stock, liquidityUsd: stock.detail.liquidityUsd }, await getSeoCatalog());
  return pageMetadata({ ...stockSeo(stock), path: stockSeo({ ...stock, id: canonicalId }).path, robots });
}

// The crawlable "About" copy is English, so its numbers are too.
const usd = (value: number, compact = false) =>
  compact ? formatCompactCurrency(value, "en-US", 1) : formatCurrency(value, "en-US", value >= 1 ? 2 : 6);

function issuersOf(detail: StockDetailData) {
  return [...new Set(detail.variants.map(variantIssuer).filter((issuer): issuer is string => Boolean(issuer)))];
}

export default async function StockPage({ params }: PageProps<"/app/stocks/[assetId]">) {
  const { assetId } = await params;

  const stock = await getSeoStock(assetId);
  if (stock === null) notFound();
  const detail = stock?.detail;
  const catalog = await getSeoCatalog();
  const related = stock ? relatedStocks(stock.id, indexedStocks(catalog)) : [];
  const issuers = detail ? issuersOf(detail) : [];
  const faq = stock && detail ? stockFaq({
    name: detail.name,
    ticker: detail.ticker,
    category: detail.category,
    priceUsd: detail.priceUsd,
    change24hPct: detail.change24hPct,
    source: detail.marketData?.source,
    retrievedAt: detail.marketData?.retrievedAt,
    issuers,
  }) : [];
  const stats = detail ? [
    { label: "Price", value: typeof detail.priceUsd === "number" && detail.priceUsd > 0 ? usd(detail.priceUsd) : undefined },
    { label: "24h change", value: typeof detail.change24hPct === "number" ? formatPercent(detail.change24hPct, "en-US") : undefined },
    { label: "24h volume", value: typeof detail.volume24hUsd === "number" ? usd(detail.volume24hUsd, true) : undefined },
    { label: "Liquidity", value: typeof detail.liquidityUsd === "number" ? usd(detail.liquidityUsd, true) : undefined },
  ].filter((stat): stat is { label: string; value: string } => Boolean(stat.value)) : [];

  // Rendered on the server so search engines can read it; the page shows it under "About".
  const about = stock && detail ? <>
    {faq.length > 0 && <JsonLd data={stockJsonLd({ path: stockSeo(stock).path, name: detail.name, faq })} />}
    <h2 className="font-display text-lg font-medium">About tokenized {detail.name}</h2>
    <p className="text-sm leading-6 text-muted">
      {detail.name} ({detail.ticker}) trades on Solana as {detail.variants.length === 1 ? "a tokenized version" : `${detail.variants.length} tokenized versions`}
      {issuers.length > 0 ? ` from ${issuers.join(", ")}` : ""}. Oren shows its live price, chart, liquidity and research, and compares swap routes from Jupiter and Titan for you to review and sign in your wallet.
    </p>
    {stats.length > 0 && <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {stats.map(stat => <div key={stat.label} className="border-t border-border pt-2">
        <dt className="text-xs text-muted">{stat.label}</dt>
        <dd className="font-medium tabular-nums">{stat.value}</dd>
      </div>)}
    </dl>}
    {detail.marketData?.retrievedAt && Number.isFinite(Date.parse(detail.marketData.retrievedAt)) &&
      <p className="text-xs text-muted">Market data: {detail.marketData.source} · <time dateTime={detail.marketData.retrievedAt}>{new Date(detail.marketData.retrievedAt).toUTCString()}</time></p>}

    {detail.variants.length > 0 && <h3 className="pt-2 font-display text-base font-medium">{detail.name} tokens on Solana</h3>}
    {detail.variants.map(variant => <div key={variant.mint} className="border-t border-border pt-3">
      <p className="font-medium">{variant.name} ({variant.symbol})</p>
      {variantIssuer(variant) && <p className="text-sm text-muted">Issuer: {variantIssuer(variant)}</p>}
      {variant.name?.endsWith(" - Backpack Securities") && <a className="text-sm text-brand-text underline" href="https://support.backpack.exchange/backpack-securities/stock-trading-hours-and-fees">Backpack Securities trading hours and fees</a>}
      <p className="mt-1 break-all text-sm">Solana mint: <a className="font-mono text-brand-text underline" href={`https://explorer.solana.com/address/${encodeURIComponent(variant.mint)}`}>{variant.mint}</a></p>
    </div>)}

    {faq.length > 0 && <>
      <h3 className="pt-2 font-display text-base font-medium">Questions about {detail.ticker}</h3>
      {faq.map(item => <div key={item.question} className="border-t border-border pt-3">
        <h4 className="font-medium">{item.question}</h4>
        <p className="mt-1 text-sm leading-6 text-muted">{item.answer}</p>
      </div>)}
    </>}

    {related.length > 0 && <nav aria-label="More tokenized stocks" className="pt-2">
      <h3 className="font-display text-base font-medium">More tokenized stocks</h3>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {related.map(other => <li key={other.id}>
          <Link className="text-brand-text underline underline-offset-4" prefetch={false} href={stockSeo(other).path}>{other.name} ({other.ticker})</Link>
        </li>)}
        <li><Link className="underline underline-offset-4" prefetch={false} href="/app/markets#stock-directory">All tokenized stocks</Link></li>
      </ul>
    </nav>}
  </> : undefined;
  return <StockDetail about={about} key={assetId} assetId={assetId} initialStock={detail} initialTitle={stock ? `${stock.name} (${stock.ticker})` : undefined} />;
}

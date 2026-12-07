import Link from "next/link";
import { JsonLd } from "@/components/seo/json-ld";
import { formatCompactCurrency, formatCurrency, formatPercent } from "@/components/ui/utils";
import { indexedStocks, relatedStocks, stockFaq, stockJsonLd, stockSeo, variantIssuer, type CatalogStock, type SeoStock } from "@/lib/seo";
import type { StockDetail } from "@/types";

// The crawlable "About" copy is English, like the page metadata and FAQ it sits
// beside, so its numbers are too.
const usd = (value: number, compact = false) =>
  compact ? formatCompactCurrency(value, "en-US", 1) : formatCurrency(value, "en-US", value >= 1 ? 2 : 6);

function issuersOf(detail: StockDetail) {
  return [...new Set(detail.variants.map(variantIssuer).filter((issuer): issuer is string => Boolean(issuer)))];
}

/** Rendered on the server so search engines can read it; the stock page shows it under "About". */
export function StockAbout({ stock, catalog }: { stock: SeoStock & { detail: StockDetail }; catalog: CatalogStock[] }) {
  const { detail } = stock;
  const related = relatedStocks(stock.id, indexedStocks(catalog));
  const issuers = issuersOf(detail);
  const faq = stockFaq({
    name: detail.name,
    ticker: detail.ticker,
    category: detail.category,
    priceUsd: detail.priceUsd,
    change24hPct: detail.change24hPct,
    source: detail.marketData?.source,
    retrievedAt: detail.marketData?.retrievedAt,
    issuers,
  });
  const stats = [
    { label: "Price", value: typeof detail.priceUsd === "number" && detail.priceUsd > 0 ? usd(detail.priceUsd) : undefined },
    { label: "24h change", value: typeof detail.change24hPct === "number" ? formatPercent(detail.change24hPct, "en-US") : undefined },
    { label: "24h volume", value: typeof detail.volume24hUsd === "number" ? usd(detail.volume24hUsd, true) : undefined },
    { label: "Liquidity", value: typeof detail.liquidityUsd === "number" ? usd(detail.liquidityUsd, true) : undefined },
  ].filter((stat): stat is { label: string; value: string } => Boolean(stat.value));

  return <>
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
  </>;
}

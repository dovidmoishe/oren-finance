import Link from "next/link";
import { JsonLd } from "@/components/seo/json-ld";
import { formatCompactCurrency, formatCurrency, formatPercent } from "@/components/ui/utils";
import { indexedStocks, stockFaq, stockJsonLd, stockSeo, variantIssuer, type CatalogStock, type SeoStock } from "@/lib/seo";
import { relatedStocks } from "@/lib/seo-related";
import { stockAboutParagraphs } from "@/lib/seo-stock-facts";
import { isPreListing, stockDisplayName, stockLabel } from "@/lib/seo-stock";
import type { StockDetail } from "@/types";

// The crawlable "About" copy is English, like the page metadata and FAQ it sits
// beside, so its numbers are too.
const usd = (value: number, compact = false) =>
  compact ? formatCompactCurrency(value, "en-US", 1) : formatCurrency(value, "en-US", value >= 1 ? 2 : 6);

function issuersOf(detail: StockDetail) {
  return [...new Set(detail.variants.map(variantIssuer).filter((issuer): issuer is string => Boolean(issuer)))];
}

/** Rendered on the server so search engines can read it; the stock page shows it under "About". */
export function StockAbout({ stock }: { stock: SeoStock & { detail: StockDetail } }) {
  const { detail } = stock;
  const issuers = issuersOf(detail);
  const name = stockDisplayName(detail.name);
  const label = stockLabel(detail.name, detail.ticker);
  const pre = isPreListing(stock.id);
  const about = pre
    ? [`${label} is listed on Oren. Oren shows its price, chart, liquidity and research, and you review any trade in your Solana wallet.`]
    : stockAboutParagraphs({
        name: detail.name,
        ticker: detail.ticker,
        symbols: detail.symbols,
        aliases: detail.aliases,
        description: detail.description,
        logoUrl: detail.logoUrl,
        variantCount: detail.variants.length,
        issuers,
      });
  const faq = stockFaq({
    id: stock.id,
    name: detail.name,
    ticker: detail.ticker,
    category: detail.category,
    priceUsd: detail.priceUsd,
    change24hPct: detail.change24hPct,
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
    {faq.length > 0 && <JsonLd data={stockJsonLd({ path: stockSeo(stock).path, name, faq })} />}
    <h2 className="font-display text-lg font-medium">{pre ? `About ${name}` : `About tokenized ${name}`}</h2>
    {about.map((paragraph) => <p key={paragraph} className="text-sm leading-6 text-muted">{paragraph}</p>)}
    {stats.length > 0 && <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {stats.map(stat => <div key={stat.label} className="border-t border-border pt-2">
        <dt className="text-xs text-muted">{stat.label}</dt>
        <dd className="font-medium tabular-nums">{stat.value}</dd>
      </div>)}
    </dl>}
    {detail.marketData?.retrievedAt && Number.isFinite(Date.parse(detail.marketData.retrievedAt)) &&
      <p className="text-xs text-muted">Market data retrieved <time dateTime={detail.marketData.retrievedAt}>{new Date(detail.marketData.retrievedAt).toUTCString()}</time></p>}

    {detail.variants.length > 0 && <h3 className="pt-2 font-display text-base font-medium">{name} tokens on Solana</h3>}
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

  </>;
}

/** Server-rendered links to related stock pages and the markets list. */
export function StockRelated({ stock, catalog }: { stock: SeoStock & { detail: StockDetail }; catalog: CatalogStock[] }) {
  const { detail } = stock;
  const pre = isPreListing(stock.id);
  const related = relatedStocks(
    { id: stock.id, category: detail.category, sectorId: detail.sectorId, issuers: issuersOf(detail) },
    indexedStocks(catalog),
  );
  if (related.length === 0) return null;
  return (
    <nav aria-label={pre ? "Related listings" : "Related tokenized stocks"}>
      <h2 className="font-display text-base font-medium">{pre ? "Related listings" : "Related tokenized stocks"}</h2>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {related.map((other) => <li key={other.id}>
          <Link className="text-brand-text underline underline-offset-4" prefetch={false} href={stockSeo(other).path}>{stockLabel(other.name, other.ticker)}</Link>
        </li>)}
        <li><Link className="underline underline-offset-4" prefetch={false} href="/app/markets">All markets</Link></li>
      </ul>
    </nav>
  );
}

import { JsonLd } from "@/components/seo/json-ld";
import { StockRelatedNav } from "@/components/seo/stock-related-nav";
import { formatCompactCurrency, formatCurrency, formatPercent } from "@/components/ui/utils";
import { stockFaq, stockJsonLd, stockSeo, variantIssuer, type CatalogStock } from "@/lib/seo";
import { relatedStockLinks } from "@/lib/seo-related-links";
import { alternateNames, cleanSymbol, descriptionSentence, joinList, legalDisplayName, listedTokenSymbols, stockAtAGlance } from "@/lib/seo-stock-facts";
import { stockResearchDate, type SeoStockAnalysis, type SeoStockNews } from "@/lib/seo-stock-research";
import { isPreListing, stockDisplayName, stockLabel } from "@/lib/seo-stock";
import type { StockDetail } from "@/types";

// The crawlable "About" copy is English, like the page metadata and FAQ it sits
// beside, so its numbers are too.
const usd = (value: number, compact = false) =>
  compact ? formatCompactCurrency(value, "en-US", 1) : formatCurrency(value, "en-US", value >= 1 ? 2 : 6);

function issuersOf(detail: StockDetail) {
  return [...new Set(detail.variants.map(variantIssuer).filter((issuer): issuer is string => Boolean(issuer)))];
}

/** Rendered on the server so search engines can read it; the stock page shows it below the tabs. */
export function StockAbout({ stock, analysis, news = [] }: {
  stock: CatalogStock & { detail: StockDetail };
  analysis?: SeoStockAnalysis;
  news?: SeoStockNews;
}) {
  const { detail } = stock;
  const issuers = issuersOf(detail);
  const name = stockDisplayName(detail.name);
  const logoUrl = detail.logoUrl ?? stock.logo;
  const pre = isPreListing(stock.id, logoUrl);
  const legalName = legalDisplayName(detail.name, detail.aliases);
  const label = stockLabel(legalName, detail.ticker);
  const tokenSymbols = listedTokenSymbols({ ...detail, logoUrl });
  const aliases = alternateNames({ ...detail, id: stock.id }, tokenSymbols, legalName);
  const description = descriptionSentence(detail.description);
  const facts = stockAtAGlance({
    ...stock,
    ...detail,
    sectorId: detail.sectorId ?? stock.sectorId,
    logoUrl,
    variantCount: detail.variants.length,
    issuers,
    tokenSymbols,
  });
  const faq = stockFaq({
    id: stock.id,
    name: detail.name,
    ticker: detail.ticker,
    category: detail.category,
    priceUsd: detail.priceUsd,
    change24hPct: detail.change24hPct,
    retrievedAt: detail.marketData?.retrievedAt,
    platformFeeBps: detail.platformFeeBps,
    issuers,
    tokenSymbols,
    logoUrl,
    analysis,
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
    {(description || legalName !== name) && <p className="text-sm leading-6 text-muted">{[legalName !== name ? `${label}.` : undefined, description].filter(Boolean).join(" ")}</p>}
    {aliases.length > 0 && <p className="text-sm leading-6 text-muted">Also called {joinList(aliases)}.</p>}
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {facts.map(({ label, value }) => <div key={label} className="border-t border-border pt-2">
        <dt className="text-sm text-muted">{label}</dt>
        <dd className="font-medium">{value}</dd>
      </div>)}
    </dl>
    {stats.length > 0 && <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {stats.map(stat => <div key={stat.label} className="border-t border-border pt-2">
        <dt className="text-xs text-muted">{stat.label}</dt>
        <dd className="font-medium tabular-nums">{stat.value}</dd>
      </div>)}
    </dl>}
    {detail.marketData?.retrievedAt && Number.isFinite(Date.parse(detail.marketData.retrievedAt)) &&
      <p className="text-xs text-muted">Market data retrieved <time dateTime={detail.marketData.retrievedAt}>{new Date(detail.marketData.retrievedAt).toUTCString()}</time></p>}

    {detail.variants.length > 0 && <h3 className="pt-2 font-display text-base font-medium">{name} tokens on Solana</h3>}
    {detail.variants.map(variant => {
      const symbol = cleanSymbol(variant.symbol);
      return <div key={variant.mint} className="border-t border-border pt-3">
        <p className="font-medium">{variant.name}{symbol ? ` (${symbol})` : ""}</p>
        {variantIssuer(variant) && <p className="text-sm text-muted">Issuer: {variantIssuer(variant)}</p>}
        {variant.name?.endsWith(" - Backpack Securities") && <a className="text-sm text-brand-text underline" href="https://support.backpack.exchange/backpack-securities/stock-trading-hours-and-fees">Backpack Securities trading hours and fees</a>}
        <p className="mt-1 break-all text-sm">Solana mint: <a className="font-mono text-brand-text underline" href={`https://explorer.solana.com/address/${encodeURIComponent(variant.mint)}`}>{variant.mint}</a></p>
      </div>;
    })}

    {news.length > 0 && <>
      <h3 className="pt-2 font-display text-base font-medium">Recent news about {name}</h3>
      <ul className="space-y-2">
        {news.map(({ title, url, publishedAt }) => <li key={url} className="text-sm">
          <a className="text-brand-text underline underline-offset-4" href={url}>{title}</a>
          {" "}<time className="text-muted" dateTime={publishedAt}>{stockResearchDate(publishedAt)}</time>
        </li>)}
      </ul>
    </>}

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
export function StockRelated({ stock, catalog }: { stock: CatalogStock & { detail: StockDetail }; catalog: CatalogStock[] }) {
  const { detail } = stock;
  const links = relatedStockLinks(
    { id: stock.id, ticker: stock.ticker, name: stock.name, logo: detail.logoUrl ?? stock.logo, category: detail.category, sectorId: detail.sectorId ?? undefined, liquidityUsd: detail.liquidityUsd, issuers: issuersOf(detail) },
    catalog,
  );
  if (links.length === 0) return null;
  return <StockRelatedNav pre={isPreListing(stock.id, detail.logoUrl ?? stock.logo)} links={links} />;
}

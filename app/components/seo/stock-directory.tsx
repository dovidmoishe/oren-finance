import { JsonLd } from "@/components/seo/json-ld";
import { DIRECTORY_GROUPS, MARKETS_FAQ, MARKETS_INTRO, directoryLinks, marketsJsonLd, type DirectoryGroup } from "@/lib/seo-directory";
import type { ListedStock } from "@/lib/seo";
import { stockDisplayName } from "@/lib/seo-stock";

function stockHref(slug: string) {
  return `/app/stocks/${encodeURIComponent(slug)}`;
}

/** Crawlable jump from the top of markets to the full list below the filter. */
export function StockDirectoryLink() {
  return <a href="#stock-directory" className="mb-3 inline-block text-sm text-muted underline underline-offset-4">Browse the stock and ETF directory</a>;
}

/** Every indexable stock, in the first HTML response, grouped for a crawler and a person. */
export function StockDirectory({ stocks }: { stocks: ListedStock[] }) {
  const links = directoryLinks(stocks);
  const grouped = DIRECTORY_GROUPS.map((group) => ({ group, links: links.filter((link) => link.group === group) })).filter((section) => section.links.length > 0);
  return <section id="stock-directory" className="mx-auto my-8 max-w-[1360px] rounded-2xl border border-border bg-panel p-5">
    <JsonLd data={marketsJsonLd(links.map((link) => ({ slug: link.slug, name: link.stock.name, ticker: link.stock.ticker })))} />
    <h1 className="font-display text-2xl font-semibold">Tokenized stocks on Solana</h1>
    <p className="mt-3 max-w-3xl text-sm leading-6 text-muted">{MARKETS_INTRO}</p>
    {grouped.map((section) => <DirectoryGroup key={section.group} group={section.group} links={section.links} />)}
    <h2 className="mt-8 font-display text-lg font-semibold">Questions</h2>
    {MARKETS_FAQ.map((item) => <div key={item.question} className="mt-4 border-t border-border pt-3">
      <h3 className="font-medium">{item.question}</h3>
      <p className="mt-1 text-sm leading-6 text-muted">{item.answer}</p>
    </div>)}
  </section>;
}

function DirectoryGroup({ group, links }: { group: DirectoryGroup; links: ReturnType<typeof directoryLinks> }) {
  return <div className="mt-8">
    <h2 className="font-display text-lg font-semibold">{group}</h2>
    <ul className="mt-4 grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
      {links.map((link) => <li key={link.slug} className="border-t border-border">
        <a className="flex items-baseline justify-between gap-2 py-3 text-sm hover:underline" href={stockHref(link.slug)}>
          {stockDisplayName(link.stock.name)} <span className="font-mono text-xs text-muted">{link.stock.ticker}</span>
        </a>
      </li>)}
    </ul>
    </div>;
}

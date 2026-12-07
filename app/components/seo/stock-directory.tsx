import Link from "next/link";
import type { getDirectoryPage } from "@/lib/seo-data";

type DirectoryPage = NonNullable<Awaited<ReturnType<typeof getDirectoryPage>>>;

/** Crawlable English link to the directory below the live markets view. */
export function StockDirectoryLink() {
  return <a href="#stock-directory" className="mb-3 inline-block text-sm text-muted underline underline-offset-4">Browse the stock and ETF directory</a>;
}

/** The paged, server-rendered list of every stock page, in English like the rest of the SEO copy. */
export function StockDirectory({ directory, page, pageUrl }: { directory: DirectoryPage; page: number; pageUrl: (page: number) => string }) {
  return <section id="stock-directory" className="mx-auto my-8 max-w-[1360px] rounded-2xl border border-border bg-panel p-5">
    <h2 className="font-display text-lg font-semibold">Stock and ETF directory</h2>
    <ul className="mt-4 grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
      {directory.stocks.map(stock => <li key={stock.id} className="border-t border-border">
        <Link className="flex items-baseline justify-between gap-2 py-3 text-sm hover:underline" prefetch={false} href={`/app/stocks/${encodeURIComponent(stock.id)}`}>
          {stock.name} <span className="font-mono text-xs text-muted">{stock.ticker}</span>
        </Link>
      </li>)}
    </ul>
    <nav aria-label="Stock directory pages" className="mt-5 flex items-center gap-4 text-sm">
      {page > 1 && <Link className="underline" href={pageUrl(page - 1)}>Previous page</Link>}
      <span>Page {page} of {directory.totalPages}</span>
      {page < directory.totalPages && <Link className="underline" href={pageUrl(page + 1)}>Next page</Link>}
    </nav>
  </section>;
}

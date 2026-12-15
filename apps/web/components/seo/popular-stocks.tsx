import { getPopularStocks } from "@/lib/seo-data";
import { stockLabel } from "@/lib/seo-stock";
import type { ListedStock } from "@/lib/seo";

/** Crawlable names on the home page, chosen from catalog volume. */
export function PopularStockList({ stocks }: { stocks: ListedStock[] }) {
  if (stocks.length === 0) return null;
  return <section aria-label="Popular tokenized stocks" className="border-t border-valley-line">
    <div className="mx-auto max-w-[1280px] px-[48px] py-[28px] at-most-1023:px-[32px] at-most-700:px-[20px]">
      <h2 className="text-[14.5px] font-medium text-valley-ink">Popular tokenized stocks</h2>
      <ul className="mt-[12px] flex flex-wrap gap-x-[20px] gap-y-[8px]">
        {stocks.map((stock) => <li key={stock.slug}>
          <a className="inline-flex min-h-[32px] items-center text-[14.5px] text-valley-muted underline-offset-4 hover:text-valley-ink hover:underline focus-visible:rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--focus)" href={`/app/stocks/${encodeURIComponent(stock.slug)}`}>
            {stockLabel(stock.stock.name, stock.stock.ticker)}
          </a>
        </li>)}
      </ul>
    </div>
  </section>;
}

export async function PopularStocks() {
  return <PopularStockList stocks={await getPopularStocks()} />;
}

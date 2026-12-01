import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { MarketsOverview } from "@/components/markets";
import { pageMetadata } from "@/lib/seo";
import { getDirectoryPage } from "@/lib/seo-data";

const markets = "/app/markets";
const pageUrl = (page: number) => page === 1 ? markets : `${markets}?page=${page}`;

function readPage(value: string | string[] | undefined) {
  if (value === undefined) return 1;
  if (value === "1") permanentRedirect(markets);
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) notFound();
  return Number(value);
}

export async function generateMetadata({ searchParams }: PageProps<"/app/markets">) {
  const page = readPage((await searchParams).page);
  return pageMetadata({
    title: page === 1 ? "Tokenized stocks on Solana" : `Tokenized stock directory · Page ${page}`,
    description: "Browse tokenized stocks and ETFs on Solana, including Tesla, NVIDIA and Apple. Compare prices, volume and liquidity, then research each stock on Oren.",
    path: pageUrl(page),
  });
}

export default async function MarketsPage({ searchParams }: PageProps<"/app/markets">) {
  const page = readPage((await searchParams).page);
  const directory = await getDirectoryPage(page);
  if (directory && page > directory.totalPages) notFound();
  if (!directory && page > 1) throw new Error("Stock directory unavailable");
  return <>
    {page === 1 && <>
      {directory && <a href="#stock-directory" className="mb-3 inline-block text-sm text-muted underline underline-offset-4">Browse the stock and ETF directory</a>}
      <MarketsOverview />
    </>}
    {directory && <section id="stock-directory" className="mx-auto my-8 max-w-[1360px] rounded-2xl border border-border bg-panel p-5">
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
    </section>}
  </>;
}

import { notFound, permanentRedirect } from "next/navigation";
import { MarketsOverview } from "@/components/markets";
import { StockDirectory, StockDirectoryLink } from "@/components/seo/stock-directory";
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
      {directory && <StockDirectoryLink />}
      <MarketsOverview />
    </>}
    {directory && <StockDirectory directory={directory} page={page} pageUrl={pageUrl} />}
  </>;
}

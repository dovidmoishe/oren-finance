import { permanentRedirect } from "next/navigation";
import { MarketsOverview } from "@/components/markets";
import { StockDirectory, StockDirectoryLink } from "@/components/seo/stock-directory";
import { MARKETS_DESCRIPTION, MARKETS_TITLE } from "@/lib/seo-directory";
import { pageMetadata } from "@/lib/seo";
import { getIndexableStocks } from "@/lib/seo-data";

export const metadata = pageMetadata({
  title: MARKETS_TITLE,
  description: MARKETS_DESCRIPTION,
  path: "/app/markets",
});

export default async function MarketsPage({ searchParams }: PageProps<"/app/markets">) {
  // Older directory pages fold into this one URL. The full list is in the first response.
  if ((await searchParams).page !== undefined) permanentRedirect("/app/markets");
  const stocks = await getIndexableStocks();
  return <>
    <StockDirectoryLink />
    <MarketsOverview />
    <StockDirectory stocks={stocks} />
  </>;
}

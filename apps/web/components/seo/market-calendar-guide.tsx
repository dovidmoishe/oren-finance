import { MarketCalendarGuideView } from "@/components/seo/market-calendar-guide-view";
import { getCalendarSeoData } from "@/lib/seo-calendar-data";
import { getPopularStocks } from "@/lib/seo-data";

const STOCK_LINKS = 8;

/** Loads the calendar's public layer on the server, so it is in the first HTML response. */
export async function MarketCalendarGuide() {
  const [data, stocks] = await Promise.all([getCalendarSeoData(), getPopularStocks()]);
  return <MarketCalendarGuideView data={data} stocks={stocks.slice(0, STOCK_LINKS)} />;
}

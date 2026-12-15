import { TradingCalendar } from "@/components/calendar";
import { MarketCalendarGuide } from "@/components/seo/market-calendar-guide";
import { pageMetadata } from "@/lib/seo";
import { CALENDAR_DESCRIPTION, CALENDAR_PATH, CALENDAR_TITLE } from "@/lib/seo-calendar";

export const metadata = pageMetadata({
  title: CALENDAR_TITLE,
  description: CALENDAR_DESCRIPTION,
  path: CALENDAR_PATH,
});

export default function CalendarPage() {
  return (
    <div className="mx-auto max-w-[1540px] pb-20">
      <TradingCalendar />
      <MarketCalendarGuide />
    </div>
  );
}

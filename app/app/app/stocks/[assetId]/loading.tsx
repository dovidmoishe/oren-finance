import { StockDetailSkeleton } from "@/components/stock/stock-detail-skeleton";

// Dynamic routes without a loading boundary are not prefetched, so a click waited on the
// server (and a cold stock lookup) with no feedback. Next prefetches this skeleton instead.
export default function StockLoading() {
  return <StockDetailSkeleton />;
}

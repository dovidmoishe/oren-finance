import type { ReactNode } from "react";
import { Skeleton, cn } from "@/components/ui";
import { dashboardCard } from "@/components/ui/dashboard-card";

/** The stock page's layout while it loads: shown right after a click and until the stock's data arrives. */
export function StockDetailSkeleton({ title, about, related }: { title?: string; about?: ReactNode; related?: ReactNode }) {
  return (
    <div className="mx-auto max-w-[1360px] space-y-4 pb-12">
      <div className="flex items-center gap-4">
        <Skeleton className="size-14 rounded-full" />
        {title ? <h1 className="font-display text-[1.75rem] font-medium tracking-[-0.03em]">{title}</h1> : <Skeleton className="h-8 w-56" />}
      </div>
      <div className="grid gap-3 @lg:grid-cols-2 @5xl:grid-cols-4 @lg:gap-4">
        {[0, 1, 2, 3].map((item) => <Skeleton className="h-44 rounded-[24px]" key={item} />)}
      </div>
      <div className="grid items-start gap-4 @3xl:grid-cols-[minmax(0,1fr)_340px]">
        <Skeleton className="h-[420px] rounded-[24px]" />
        <Skeleton className="h-[420px] rounded-[24px]" />
      </div>
      {/* The server render lands here, so the token details stay readable before the stock loads. */}
      {about ? <section className={cn(dashboardCard, "space-y-3 p-5 @lg:p-6")}>{about}</section> : null}
      {related ? <section className={cn(dashboardCard, "p-5 @lg:p-6")}>{related}</section> : null}
    </div>
  );
}

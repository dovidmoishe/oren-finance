import { T } from "@/i18n/t";

const card = "rounded-[24px] border border-border bg-panel";

/** Mirrors the dashboard: four tiles, the chart beside allocation, then positions. */
export function PortfolioSkeleton() {
  return (
    <div className="mx-auto max-w-[90rem] space-y-3 @lg:space-y-4" role="status">
      <span className="sr-only"><T k="common.loading" /></span>
      <div aria-hidden="true" className="grid animate-pulse gap-3 motion-reduce:animate-none @lg:grid-cols-2 @lg:gap-4 @5xl:grid-cols-[1.35fr_1fr_1fr_1fr]">
        {[0, 1, 2, 3].map((item) => (
          <div className={`${card} flex min-h-44 flex-col p-5`} key={item}>
            <div className="size-10 rounded-full bg-panel-subtle" />
            <div className="mt-auto h-8 w-32 rounded-lg bg-panel-subtle" />
            <div className="mt-2 h-3 w-20 rounded bg-panel-subtle" />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="grid animate-pulse gap-3 motion-reduce:animate-none @lg:gap-4 @5xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className={`${card} h-80`} />
        <div className={`${card} h-80`} />
      </div>
      <div aria-hidden="true" className={`${card} animate-pulse space-y-2 p-5 motion-reduce:animate-none`}>
        <div className="mb-4 h-10 w-52 rounded-full bg-panel-subtle" />
        {[0, 1, 2, 3].map((item) => <div className="h-14 rounded-xl bg-panel-subtle" key={item} />)}
      </div>
    </div>
  );
}

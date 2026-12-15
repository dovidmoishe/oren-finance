import type { ReactNode } from "react";

export const panelClass = "rounded-[24px] bg-white shadow-ring";
export const textLinkClass = "inline-flex min-h-[40px] items-center gap-[6px] text-[13.5px] font-medium text-brand-text underline-offset-4 hover:underline focus-visible:rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
export const badgeClass = "inline-flex items-center whitespace-nowrap rounded-full bg-brand-soft px-[10px] py-[3px] text-[11.5px] font-medium text-brand-text ring-1 ring-brand-line";

/** A marketing-page section: hairline rule, headline on the left, optional intro or action on the right. No eyebrow labels (see brand.md). */
export function PageSection({ id, title, intro, aside, children, className = "" }: {
  id: string;
  title: ReactNode;
  intro?: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return <section aria-labelledby={`${id}-heading`} className={`scroll-mt-[96px] border-t border-valley-line py-[72px] at-most-767:py-[48px] ${className}`} id={id}>
    <div className="mb-[36px] grid grid-cols-[minmax(0,1fr)_minmax(0,400px)] items-end gap-x-[48px] gap-y-[14px] at-most-900:grid-cols-1 at-most-767:mb-[28px]">
      <div>
        <h2 className="text-balance text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.08] tracking-[-.05em]" id={`${id}-heading`}>{title}</h2>
      </div>
      {intro || aside ? <div className="flex flex-col items-end gap-[12px] justify-self-end text-right at-most-900:items-start at-most-900:justify-self-start at-most-900:text-left">
        {intro ? <p className="text-pretty text-[15px] leading-[1.6] text-valley-muted">{intro}</p> : null}
        {aside}
      </div> : null}
    </div>
    {children}
  </section>;
}

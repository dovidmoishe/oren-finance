import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { InterfaceIcon } from "./interface-icon";
import { cn } from "./utils";

/** Every dashboard card shares one surface: white, a hairline border and 24px corners. */
export const dashboardCard = "rounded-[24px] border border-border bg-panel";

/** Cards rise into place once, in reading order. Pick by the card's position on the page. */
export const rise = [
  "motion-safe:animate-[dashboard-rise_560ms_cubic-bezier(.22,1,.36,1)_both]",
  "motion-safe:animate-[dashboard-rise_560ms_cubic-bezier(.22,1,.36,1)_60ms_both]",
  "motion-safe:animate-[dashboard-rise_560ms_cubic-bezier(.22,1,.36,1)_120ms_both]",
  "motion-safe:animate-[dashboard-rise_560ms_cubic-bezier(.22,1,.36,1)_180ms_both]",
  "motion-safe:animate-[dashboard-rise_560ms_cubic-bezier(.22,1,.36,1)_240ms_both]",
  "motion-safe:animate-[dashboard-rise_560ms_cubic-bezier(.22,1,.36,1)_300ms_both]",
  "motion-safe:animate-[dashboard-rise_560ms_cubic-bezier(.22,1,.36,1)_360ms_both]",
] as const;

/** A round, quiet chip that holds a card's outline icon. */
export function IconChip({ icon }: { icon: LucideIcon }) {
  return (
    <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-panel-subtle text-foreground">
      <InterfaceIcon icon={icon} size={18} strokeWidth={1.5} />
    </span>
  );
}

/**
 * A number tile: icon chip and an optional action on top, the value and its label below.
 * `compact` is for supporting figures, such as a stock's volume, that sit under a larger headline.
 */
export function StatTile({ icon, label, children, action, className, valueClassName, compact = false }: {
  icon: LucideIcon;
  label: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
  valueClassName?: string;
  compact?: boolean;
}) {
  return (
    <section aria-label={label} className={cn(dashboardCard, "flex min-w-0 flex-col p-5", compact ? "min-h-36" : "min-h-44", className)}>
      <div className="flex items-start justify-between gap-3">
        <IconChip icon={icon} />
        {action}
      </div>
      <p className={cn("mt-auto break-words leading-none font-medium tracking-[-0.035em] font-money tabular-nums", compact ? "pt-4 text-2xl" : "pt-6 text-[1.75rem]", valueClassName)}>{children}</p>
      <h2 className="mt-2 font-normal! text-sm text-muted">{label}</h2>
    </section>
  );
}

"use client";

import Link from "next/link";
import { useReducedMotion } from "framer-motion";
import * as m from "motion/react-m";
import { cn } from "@/components/ui";
import { AnimatedNavigationIcon, type NavigationIconName } from "./AnimatedIcons";

// Motion's lightweight entry points: importing anything from `motion/react`
// also evaluates its full `motion` component and every feature (drag, layout,
// projection) into the first bundle. `m` animates once the shell's LazyMotion
// loads the features; the same framer-motion copy backs `motion/react-m`.
const MotionLink = m.create(Link);

export function NavigationLink({ href, label, icon, active, compact, onNavigate, badge, highlightId }: {
  href: string;
  label: string;
  icon: NavigationIconName;
  active: boolean;
  compact: boolean;
  onNavigate: () => void;
  /** A short tag after the label, like "Soon". Hidden when the sidebar is collapsed. */
  badge?: string;
  /** Links sharing this id slide one highlight between them instead of swapping it. */
  highlightId?: string;
}) {
  const reducedMotion = useReducedMotion();
  return (
    <MotionLink
      animate="rest"
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative isolate flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-normal outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus lg:min-h-10 pointer-coarse:min-h-11",
        active ? cn("text-foreground [&_svg]:text-brand", !highlightId && "bg-nav-pill shadow-ring") : "text-muted hover:bg-nav-pill/60 hover:text-foreground",
        compact && "mx-auto size-11 min-h-0 justify-center px-0 lg:min-h-0",
      )}
      href={href}
      initial="rest"
      // App pages read the locale cookie, so they are dynamic and Next skips them by
      // default; every tab click then waited on the server. The sidebar is a handful of
      // links, so prefetch each page in full (kept for five minutes) to switch instantly.
      prefetch
      onClick={onNavigate}
      title={compact ? label : undefined}
      whileFocus={reducedMotion ? undefined : "hover"}
      whileHover={reducedMotion ? undefined : "hover"}
    >
      {active && highlightId ? (
        <m.span
          aria-hidden="true"
          className="absolute inset-0 -z-10 rounded-xl bg-nav-pill shadow-ring"
          layoutId={highlightId}
          transition={reducedMotion ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 42, mass: 0.8 }}
        />
      ) : null}
      <AnimatedNavigationIcon name={icon} />
      <span className={cn(compact && "sr-only", active && "font-medium")}>{label}{badge && compact ? `, ${badge}` : null}</span>
      {badge && !compact ? <span className="ms-auto rounded-full bg-brand-soft px-1.5 py-px text-[10.5px] font-medium text-brand-text">{badge}</span> : null}
    </MotionLink>
  );
}

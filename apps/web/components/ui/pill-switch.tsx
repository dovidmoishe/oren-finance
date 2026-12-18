"use client";

import { useReducedMotion } from "framer-motion";
import * as m from "motion/react-m";
import { cn } from "@/components/ui";

/**
 * Round segmented control. The white highlight slides to the chosen option.
 * `id` must be unique on the page so two switches never share a highlight.
 */
export function PillSwitch<T extends string>({ id, label, options, value, onChange, size = "md", className }: {
  id: string;
  label: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  size?: "sm" | "md";
  className?: string;
}) {
  const reducedMotion = useReducedMotion();
  return (
    <div aria-label={label} className={cn("inline-flex min-w-0 shrink-0 gap-0.5 overflow-x-auto rounded-full bg-panel-subtle p-1", className)} role="group">
      {options.map((option) => {
        const active = option.id === value;
        return (
          <button
            aria-pressed={active}
            className={cn(
              "relative isolate shrink-0 whitespace-nowrap rounded-full font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-focus pointer-coarse:min-h-11",
              size === "sm" ? "min-h-8 px-3 text-[13px]" : "min-h-9 px-4 text-sm",
              active ? "text-foreground" : "text-muted hover:text-foreground",
            )}
            key={option.id}
            onClick={() => onChange(option.id)}
            type="button"
          >
            {active ? (
              <m.span
                aria-hidden="true"
                className="absolute inset-0 -z-10 rounded-full bg-panel shadow-ring"
                layoutId={id}
                transition={reducedMotion ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 40, mass: 0.7 }}
              />
            ) : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

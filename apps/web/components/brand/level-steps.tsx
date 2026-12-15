import { Check } from "lucide-react";
import { cn } from "@/components/ui/utils";

/**
 * A short trail of levels for multi-step flows, in the roadmap's style: done steps carry a
 * lavender check, the current one is ink, the rest wait in muted outline.
 */
export function LevelSteps({ total, current, label, className }: { total: number; current: number; label: string; className?: string }) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <ol aria-hidden className="flex items-center">
        {Array.from({ length: total }, (_, index) => (
          <li className="flex items-center" key={index}>
            {index > 0 ? <span className={cn("h-[2px] w-5", index <= current ? "bg-brand" : "bg-border-strong")} /> : null}
            <span className={cn(
              "grid size-[22px] place-items-center rounded-full text-[10.5px] font-medium",
              index < current && "bg-brand text-white",
              index === current && "bg-primary text-primary-foreground shadow-[0_0_0_3px_var(--brand-soft)]",
              index > current && "border border-border-strong text-muted",
            )}>
              {index < current ? <Check size={12} strokeWidth={3} /> : index + 1}
            </span>
          </li>
        ))}
      </ol>
      <span className="text-xs text-muted">{label}</span>
    </div>
  );
}

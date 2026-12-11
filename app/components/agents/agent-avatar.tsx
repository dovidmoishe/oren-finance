import { cn } from "@/components/ui";
import { monogram, type AgentState } from "@/lib/agents";

const dotClass: Record<AgentState, string> = {
  running: "bg-success",
  paused: "bg-warning",
  ended: "bg-muted",
};

const sizeClass = {
  sm: "size-6 text-[11px]",
  md: "size-10 text-base",
  lg: "size-12 text-lg",
} as const;

/**
 * An agent's monogram on the accent tint, with a status dot when `state` is
 * given. Decorative: the name and status are always written beside it.
 */
export function AgentAvatar({ name, state, size = "md", className }: { name: string; state?: AgentState; size?: keyof typeof sizeClass; className?: string }) {
  return (
    <span aria-hidden className={cn("relative inline-grid shrink-0 place-items-center rounded-full bg-accent-lavender/35 font-display font-medium text-foreground", sizeClass[size], className)}>
      {monogram(name)}
      {state ? (
        <span className={cn("absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-panel", dotClass[state], size === "sm" && "size-2.5")} />
      ) : null}
    </span>
  );
}

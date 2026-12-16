import { cn } from "@/components/ui";
import { agentPalette, portraits } from "../agent/agent-portraits";
import type { AgentState } from "@/lib/agents";

const dotClass: Record<AgentState, string> = {
  running: "bg-success",
  paused: "bg-warning",
  ended: "bg-muted",
};

const sizeClass = {
  sm: "size-6",
  md: "size-12",
  lg: "size-16",
} as const;

/** Decorative. The agent's name and state are written beside the portrait. */
export function AgentAvatar({ seed, state, size = "md" }: { seed: string; state?: AgentState; size?: keyof typeof sizeClass }) {
  const palette = agentPalette(seed);
  return (
    <span
      aria-hidden
      className={cn("relative inline-grid shrink-0 place-items-center rounded-[36%] shadow-ring", sizeClass[size])}
      style={{ backgroundImage: `linear-gradient(145deg, ${palette.from}, ${palette.to})` }}
    >
      <svg viewBox="0 0 16 16" className="size-[77%]" fill={palette.ink ? "#49352f" : "#fff3dc"}>
        <path d={portraits[palette.portrait]} fillRule="evenodd" />
      </svg>
      {state ? (
        <span className={cn("absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-panel", dotClass[state], size === "sm" && "size-2.5")} />
      ) : null}
    </span>
  );
}

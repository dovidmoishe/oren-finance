import { ArrowDown } from "lucide-react";
import type { Stage } from "./growth-model";
import { percent } from "./model";

/**
 * Funnel steps as bars sized against the first step, with the share that made
 * it from one step to the next between them.
 */
export function FunnelChart({
  stages,
  compact = false,
}: {
  stages: Stage[];
  compact?: boolean;
}) {
  const first = Math.max(1, stages[0]?.value ?? 0);
  return (
    <ol className="grid">
      {stages.map((stage) => (
        <li key={stage.label} className="grid">
          {stage.fromPrevious != null && (
            <span
              className={`flex items-center gap-1.5 pl-1 text-[13px] text-muted ${compact ? "py-1.5" : "py-2"}`}
            >
              <ArrowDown size={13} strokeWidth={2} aria-hidden="true" />
              {percent(stage.fromPrevious)} made it
            </span>
          )}
          <div className="flex items-baseline justify-between gap-3">
            <span className={`min-w-0 truncate ${compact ? "text-[13px]" : "text-[15px]"}`}>
              {stage.label}
            </span>
            <span
              className={`font-money font-medium tracking-[-0.02em] tabular-nums ${compact ? "text-[15px]" : "text-xl"}`}
            >
              {stage.value.toLocaleString("en-US")}
            </span>
          </div>
          <span
            className={`mt-1.5 block overflow-hidden rounded-md bg-chart-bar/45 ${compact ? "h-3" : "h-5"}`}
            aria-hidden="true"
          >
            <span
              className="block h-full rounded-md bg-chart-bar-strong"
              style={{
                width: `${Math.max(stage.value ? 1 : 0, (stage.value / first) * 100)}%`,
              }}
            />
          </span>
          {!compact && (
            <span className="mt-1.5 text-[13px] text-muted">{stage.detail}</span>
          )}
        </li>
      ))}
    </ol>
  );
}

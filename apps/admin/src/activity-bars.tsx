import type { Stage } from "./growth-model";

/**
 * Agent activity counts as bars sized against the largest. Each count is
 * measured on its own, so no bar is a share of another.
 */
export function ActivityBars({
  stages,
  compact = false,
}: {
  stages: Stage[];
  compact?: boolean;
}) {
  const largest = Math.max(1, ...stages.map((stage) => stage.value));
  return (
    <ol className={`grid ${compact ? "gap-3.5" : "gap-5"}`}>
      {stages.map((stage) => (
        <li key={stage.label} className="grid">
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
                width: `${Math.max(stage.value ? 1 : 0, (stage.value / largest) * 100)}%`,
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

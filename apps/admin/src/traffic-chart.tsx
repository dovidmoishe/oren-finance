import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { axisLabel, dayLabel, hasObservation, niceScale } from "./model";
import type { Day } from "./types";

const margin = { left: 44, right: 8, top: 12, bottom: 28 };

/** A column whose top corners are rounded and whose foot sits on the baseline. */
function column(x: number, y: number, width: number, baseline: number) {
  const height = Math.max(0, baseline - y);
  const r = Math.min(4, width / 2, height);
  return `M${x},${baseline}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${baseline}Z`;
}

/**
 * Daily pageviews as columns, with that day's visitors drawn inside each one.
 * Hover, touch or the arrow keys read a day; missing days leave a gap.
 */
export function TrafficChart({
  days,
  uniques = [],
}: {
  days: Day[];
  uniques?: { day: string; value: number }[];
}) {
  const container = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(1000);
  const height = 260;
  const [active, setActive] = useState<number | null>(null);
  const [fromKeyboard, setFromKeyboard] = useState(false);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.max(280, Math.round(entry.contentRect.width))),
    );
    if (container.current) observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  const visitors = new Map(uniques.map((item) => [item.day, item.value]));
  const plotRight = width - margin.right;
  const baseline = height - margin.bottom;
  // Three steps keep the grid quiet; the readout carries exact values.
  const scale = niceScale(
    Math.max(0, ...days.map((day) => (hasObservation(day) ? day.value : 0))),
    3,
  );
  const ticks = Array.from(
    { length: Math.round(scale.max / scale.step) + 1 },
    (_, index) => index * scale.step,
  );
  const slot = (plotRight - margin.left) / Math.max(1, days.length);
  const gap = slot > 12 ? Math.min(10, slot * 0.3) : 1;
  const barWidth = Math.max(1, Math.min(36, slot - gap));
  const center = (index: number) => margin.left + slot * index + slot / 2;
  const y = (value: number) =>
    margin.top + (1 - value / scale.max) * (baseline - margin.top);
  // Evenly spaced date labels, counted back from the latest day.
  const stride = Math.max(1, Math.ceil(days.length / (width < 600 ? 4 : 7)));
  const labelIndices: number[] = [];
  for (let index = days.length - 1; index >= 0; index -= stride)
    labelIndices.unshift(index);
  const point = active == null ? undefined : days[active];
  const indexAt = (clientX: number) => {
    // Set on first render; pointer events only reach a mounted chart.
    const box = svg.current!.getBoundingClientRect();
    const px = ((clientX - box.left) / box.width) * width;
    return Math.min(
      days.length - 1,
      Math.max(0, Math.floor((px - margin.left) / slot)),
    );
  };
  function move(event: KeyboardEvent<HTMLDivElement>) {
    const next =
      event.key === "ArrowRight"
        ? (active ?? -1) + 1
        : event.key === "ArrowLeft"
          ? (active ?? days.length) - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? days.length - 1
              : null;
    if (next == null) return;
    event.preventDefault();
    setFromKeyboard(true);
    setActive(Math.min(days.length - 1, Math.max(0, next)));
  }
  const flip = active != null && center(active) > width * 0.6;
  const latest = days.reduce(
    (last, day, index) => (hasObservation(day) ? index : last),
    -1,
  );
  return (
    <div
      className="min-w-0 rounded-lg px-3 pb-3"
      tabIndex={0}
      role="group"
      aria-label="Daily pageviews chart. Use the arrow keys to read each day."
      onKeyDown={move}
      onFocus={() => {
        setFromKeyboard(true);
        setActive((value) => value ?? Math.max(0, latest));
      }}
      onBlur={() => setActive(null)}
    >
      <div className="relative" ref={container}>
        <svg
          ref={svg}
          viewBox={`0 0 ${width} ${height}`}
          className="block h-[260px] w-full touch-pan-y select-none"
          role="img"
          aria-label="Daily pageviews and visitors, with gaps for missing days"
          onPointerMove={(event) => {
            setFromKeyboard(false);
            setActive(indexAt(event.clientX));
          }}
          onPointerDown={(event) => setActive(indexAt(event.clientX))}
          onPointerLeave={() => {
            if (!fromKeyboard) setActive(null);
          }}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={margin.left}
                y1={y(tick)}
                x2={plotRight}
                y2={y(tick)}
                className={tick === 0 ? "stroke-border-strong" : "stroke-grid"}
                strokeDasharray={tick === 0 ? undefined : "3 5"}
                strokeWidth="1"
                shapeRendering="crispEdges"
              />
              <text
                x={margin.left - 12}
                y={y(tick)}
                dy="0.32em"
                textAnchor="end"
                className="fill-muted font-money text-[13px] tabular-nums"
              >
                {axisLabel(tick, scale.max)}
              </text>
            </g>
          ))}
          {active != null && (
            <rect
              x={margin.left + slot * active + 1}
              y={margin.top - 6}
              width={Math.max(1, slot - 2)}
              height={baseline - margin.top + 6}
              rx="6"
              className="fill-panel"
            />
          )}
          {days.map((day, index) => {
            const left = center(index) - barWidth / 2;
            if (!hasObservation(day))
              return (
                <line
                  key={day.day}
                  x1={left}
                  x2={left + barWidth}
                  y1={baseline - 1.5}
                  y2={baseline - 1.5}
                  className="stroke-border-strong"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
              );
            const seen = visitors.get(day.day);
            const dimmed = active != null && active !== index;
            return (
              <g
                key={day.day}
                className={`transition-opacity duration-150 motion-reduce:transition-none ${dimmed ? "opacity-55" : ""} ${day.status === "partial" ? "[&>path]:opacity-50" : ""}`}
                data-partial={day.status === "partial" || undefined}
              >
                <path
                  d={column(left, y(day.value), barWidth, baseline)}
                  className="fill-chart-bar"
                >
                  {/* One string: React 19 renders an empty <title> for mixed children. */}
                  <title>{`${day.day}: ${day.value.toLocaleString("en-US")} pageviews (${day.status})`}</title>
                </path>
                {seen != null && seen > 0 && (
                  <path
                    d={column(left, y(Math.min(seen, day.value)), barWidth, baseline)}
                    className="fill-chart-bar-strong"
                  />
                )}
              </g>
            );
          })}
          {labelIndices.map((index) => (
            <text
              key={days[index].day}
              x={center(index)}
              y={height - 6}
              textAnchor="middle"
              className={`text-[13px] ${active === index ? "fill-foreground" : "fill-muted"}`}
            >
              {new Date(`${days[index].day}T12:00Z`).toLocaleDateString("en-GB", {
                day: "numeric",
                month: "short",
                timeZone: "UTC",
              })}
            </text>
          ))}
        </svg>
        {point && active != null && (
          <div
            className="pointer-events-none absolute top-0 z-10 min-w-48 rounded-2xl bg-surface px-4 py-3 text-[13px] shadow-pop"
            style={{
              left: `${(center(active) / width) * 100}%`,
              transform: `translateX(${flip ? "calc(-100% - 22px)" : "22px"})`,
            }}
            aria-hidden="true"
          >
            <p className="text-muted">{dayLabel(point.day)}</p>
            {hasObservation(point) ? (
              <dl className="mt-2 grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1">
                <span className="size-2.5 rounded-[3px] bg-chart-bar" />
                <dt>Pageviews</dt>
                <dd className="text-right font-money font-medium tabular-nums">
                  {point.value.toLocaleString("en-US")}
                </dd>
                {visitors.has(point.day) && (
                  <>
                    <span className="size-2.5 rounded-[3px] bg-chart-bar-strong" />
                    <dt>Visitors</dt>
                    <dd className="text-right font-money font-medium tabular-nums">
                      {visitors.get(point.day)!.toLocaleString("en-US")}
                    </dd>
                  </>
                )}
                {point.status === "partial" && (
                  <p className="col-span-3 mt-1 text-muted">Partial day</p>
                )}
              </dl>
            ) : (
              <p className="mt-1.5 text-muted">No data for this day</p>
            )}
          </div>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {fromKeyboard && point
          ? `${dayLabel(point.day)}: ${hasObservation(point) ? `${point.value.toLocaleString("en-US")} pageviews${visitors.has(point.day) ? `, ${visitors.get(point.day)!.toLocaleString("en-US")} visitors` : ""}` : "no data"}`
          : ""}
      </p>
    </div>
  );
}

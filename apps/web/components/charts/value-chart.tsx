"use client";

import { ChartLine as ChartLineIcon, type LucideIcon } from "lucide-react";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import type { MarketChartRange } from "./market-chart";
import { InterfaceIcon } from "@/components/ui/interface-icon";
import { cn, formatCurrency, formatPercent } from "@/components/ui";
import { useI18n } from "@/i18n/i18n";
import { PillSwitch } from "@/components/ui/pill-switch";

const RANGES = ["24H", "7D", "30D", "90D", "1Y"] as const satisfies readonly MarketChartRange[];
const PAD = { top: 16, right: 8, bottom: 28, left: 8 };

type Point = { timestamp: number; value: number };

/**
 * A value over the chosen range: one ink line that draws itself in, a soft fill below it,
 * and a crosshair that names the value under the pointer. Used for the portfolio and stocks.
 */
export function ValueChart({ data, loading, error, hidden = false, range, onRangeChange, className, title, icon = ChartLineIcon, heading, actions, body, footer, emptyDescription, rangeSwitchId = "value-chart-range" }: {
  data: Point[];
  loading: boolean;
  error?: string;
  hidden?: boolean;
  range: MarketChartRange;
  onRangeChange: (range: MarketChartRange) => void;
  className?: string;
  title: string;
  icon?: LucideIcon;
  /** Replaces the icon, title and range change, for example with a stock's price. The range switch then sits under the chart. */
  heading?: ReactNode;
  /** Extra controls after the range switch, such as a Simple / Pro view switch. */
  actions?: ReactNode;
  /** Replaces the line chart, for example with the pro candlestick chart. */
  body?: ReactNode;
  /** A quiet row at the bottom of the card, such as volume and liquidity. */
  footer?: ReactNode;
  emptyDescription?: string;
  rangeSwitchId?: string;
}) {
  const { locale, timeZone, t } = useI18n();
  const gradientId = useId();
  // The frame is held in state, not a ref, so measuring starts whenever it mounts. A `body`
  // (such as the pro chart) replaces the frame, and switching back must observe the new one.
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hover, setHover] = useState<number>();

  useEffect(() => {
    if (!frame) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width: Math.round(width), height: Math.round(height) });
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, [frame]);

  const points = useMemo(() => [...data].filter(({ value }) => Number.isFinite(value)).sort((a, b) => a.timestamp - b.timestamp), [data]);
  const ready = !loading && !error && !hidden && points.length > 1 && size.width > 0;

  const geometry = useMemo(() => {
    if (points.length < 2 || !size.width) return undefined;
    const values = points.map(({ value }) => value);
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (min === max) { min -= 1; max += 1; }
    const spread = max - min;
    min -= spread * 0.08;
    max += spread * 0.08;
    const first = points[0].timestamp;
    const span = Math.max(points[points.length - 1].timestamp - first, 1);
    const innerWidth = size.width - PAD.left - PAD.right;
    const innerHeight = size.height - PAD.top - PAD.bottom;
    const x = (timestamp: number) => PAD.left + ((timestamp - first) / span) * innerWidth;
    const y = (value: number) => PAD.top + (1 - (value - min) / (max - min)) * innerHeight;
    const coords = points.map(({ timestamp, value }) => [x(timestamp), y(value)] as const);
    // Smooth with a light monotone-ish curve: control points sit a third of the way to each neighbour.
    const line = coords.reduce((path, [px, py], index) => {
      if (index === 0) return `M${px},${py}`;
      const [qx, qy] = coords[index - 1];
      const dx = (px - qx) / 3;
      return `${path} C${qx + dx},${qy} ${px - dx},${py} ${px},${py}`;
    }, "");
    const base = PAD.top + innerHeight;
    const area = `${line} L${coords[coords.length - 1][0]},${base} L${coords[0][0]},${base} Z`;
    const grid = [0.25, 0.5, 0.75].map((fraction) => PAD.top + fraction * innerHeight);
    return { coords, line, area, grid, base };
  }, [points, size]);

  const first = points[0]?.value;
  const last = points[points.length - 1]?.value;
  const delta = first !== undefined && last !== undefined ? last - first : undefined;
  const deltaPct = delta !== undefined && first ? (delta / first) * 100 : undefined;
  const dateFormat = new Intl.DateTimeFormat(locale, range === "24H"
    ? { timeZone, hour: "numeric", minute: "2-digit" }
    : { timeZone, month: "short", day: "numeric" });
  const hoverFormat = new Intl.DateTimeFormat(locale, { timeZone, dateStyle: "medium", timeStyle: "short" });
  const hovered = hover !== undefined && geometry ? { point: points[hover], coord: geometry.coords[hover] } : undefined;

  function pointAt(clientX: number) {
    if (!geometry || !frame) return;
    const left = frame.getBoundingClientRect().left;
    const pointerX = clientX - left;
    let nearest = 0;
    geometry.coords.forEach(([cx], index) => {
      if (Math.abs(cx - pointerX) < Math.abs(geometry.coords[nearest][0] - pointerX)) nearest = index;
    });
    setHover(nearest);
  }

  const rangeSwitch = (
    <PillSwitch
      id={rangeSwitchId}
      label={t("common.chartRange")}
      onChange={onRangeChange}
      options={RANGES.map((id) => ({ id, label: id }))}
      size="sm"
      value={range as (typeof RANGES)[number]}
    />
  );

  return (
    <section aria-label={title} className={cn("flex min-w-0 flex-col rounded-[24px] border border-border bg-panel p-5 @lg:p-6", className)}>
      {heading ?? <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-panel-subtle text-foreground">
            <InterfaceIcon icon={icon} size={18} strokeWidth={1.5} />
          </span>
          <div className="min-w-0">
            <h2 className="text-base">{title}</h2>
            {(ready || (body && points.length > 1)) && delta !== undefined ? (
              <p className={cn("text-xs font-medium font-money tabular-nums", delta > 0 ? "text-positive" : delta < 0 ? "text-negative" : "text-muted")}>
                {(delta > 0 ? "+" : "") + formatCurrency(delta, locale)} · {formatPercent(deltaPct, locale, true)}
              </p>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">{rangeSwitch}{actions}</div>
      </div>}

      {body ? <div className="mt-4 min-w-0 flex-1">{body}</div> : <div
        className="relative mt-4 min-h-56 flex-1 touch-pan-y select-none"
        onPointerLeave={() => setHover(undefined)}
        onPointerMove={(event) => pointAt(event.clientX)}
        ref={setFrame}
      >
        {ready && geometry ? (
          <svg aria-label={title} className="absolute inset-0 size-full overflow-visible" role="img">
            <defs>
              <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--chart-area)" stopOpacity="0.22" />
                <stop offset="100%" stopColor="var(--chart-area)" stopOpacity="0" />
              </linearGradient>
            </defs>
            {geometry.grid.map((gy) => (
              <line key={gy} stroke="var(--chart-grid)" strokeDasharray="3 5" x1={PAD.left} x2={size.width - PAD.right} y1={gy} y2={gy} />
            ))}
            <g key={`${range}-${points.length}-${points[points.length - 1].timestamp}`}>
              <path className="motion-safe:animate-[chart-fade_700ms_ease-out_300ms_both]" d={geometry.area} fill={`url(#${gradientId})`} />
              <path
                className="motion-safe:animate-[chart-draw_1100ms_cubic-bezier(.65,0,.35,1)_both]"
                d={geometry.line}
                fill="none"
                pathLength={1}
                stroke="var(--chart-line)"
                strokeDasharray="1 1"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
              />
              <circle className="motion-safe:animate-[chart-fade_300ms_ease-out_1000ms_both]" cx={geometry.coords[geometry.coords.length - 1][0]} cy={geometry.coords[geometry.coords.length - 1][1]} fill="var(--chart-line)" r={4} stroke="var(--panel)" strokeWidth={2} />
            </g>
            {hovered ? (
              <g>
                <line stroke="var(--chart-crosshair)" x1={hovered.coord[0]} x2={hovered.coord[0]} y1={PAD.top} y2={geometry.base} />
                <circle cx={hovered.coord[0]} cy={hovered.coord[1]} fill="var(--panel)" r={5} stroke="var(--chart-line)" strokeWidth={2} />
              </g>
            ) : null}
            <text className="fill-[var(--chart-text)] text-[13px]" x={PAD.left} y={size.height - 6}>{dateFormat.format(points[0].timestamp)}</text>
            <text className="fill-[var(--chart-text)] text-[13px]" textAnchor="end" x={size.width - PAD.right} y={size.height - 6}>{dateFormat.format(points[points.length - 1].timestamp)}</text>
          </svg>
        ) : (
          <div className="absolute inset-0 grid place-items-center text-center">
            {loading ? (
              <div aria-hidden="true" className="size-full animate-pulse rounded-2xl bg-panel-subtle motion-reduce:animate-none" />
            ) : (
              <div className="max-w-xs px-4">
                <p className="text-sm font-medium">{hidden ? "••••••" : error ? t("common.chartUnavailable") : t("common.noChartHistory")}</p>
                {!hidden ? <p className="mt-1 text-xs leading-5 text-muted">{error || emptyDescription || t("common.chartEmptyDefault")}</p> : null}
              </div>
            )}
            {loading ? <span className="sr-only" role="status">{t("common.loadingChart")}</span> : null}
          </div>
        )}
        {ready && hovered ? (
          <div
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-[10px] bg-foreground px-2.5 py-1.5 text-center text-[13px] text-panel shadow-lift"
            role="status"
            style={{ left: Math.min(Math.max(hovered.coord[0], 70), size.width - 70) }}
          >
            <p className="font-money font-semibold tabular-nums">{formatCurrency(hovered.point.value, locale)}</p>
            <p className="mt-0.5 opacity-70">{hoverFormat.format(hovered.point.timestamp)}</p>
          </div>
        ) : null}
      </div>}
      {heading ? <div className="mt-4 flex flex-wrap items-center justify-between gap-2">{rangeSwitch}{actions}</div> : null}
      {footer}
    </section>
  );
}

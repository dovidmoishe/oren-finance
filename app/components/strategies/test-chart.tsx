"use client";

import { useEffect, useMemo, useState } from "react";
import { cn } from "@/components/ui";

const PAD = { top: 12, right: 8, bottom: 8, left: 8 };

export interface TestChartPoint {
  label: string;
  rules: number;
  hold: number;
}

/**
 * Two lines over a test's market days: the rules' value in ink, buying and
 * holding the same assets dashed beside it, on one scale. The ink and fill
 * follow the app's value chart; hovering names both values for that day.
 */
export function TestChart({ points, format, labels, className }: {
  points: TestChartPoint[];
  format: (value: number) => string;
  labels: { rules: string; hold: string };
  className?: string;
}) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hover, setHover] = useState<number>();

  useEffect(() => {
    if (!frame) return;
    const observer = new ResizeObserver(([entry]) => {
      setSize({ width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height) });
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, [frame]);

  const geometry = useMemo(() => {
    if (points.length < 2 || !size.width) return undefined;
    const values = points.flatMap((p) => [p.rules, p.hold]);
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (min === max) { min -= 1; max += 1; }
    const spread = max - min;
    min -= spread * 0.1;
    max += spread * 0.1;
    const innerWidth = size.width - PAD.left - PAD.right;
    const innerHeight = size.height - PAD.top - PAD.bottom;
    const x = (i: number) => PAD.left + (i / (points.length - 1)) * innerWidth;
    const y = (v: number) => PAD.top + (1 - (v - min) / (max - min)) * innerHeight;
    const path = (key: "rules" | "hold") => points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p[key])}`).join(" ");
    return { x, y, rules: path("rules"), hold: path("hold"), floor: size.height - PAD.bottom };
  }, [points, size]);

  const active = hover === undefined ? undefined : points[hover];

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-0.5 w-4 rounded-full bg-foreground" />{labels.rules}</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-0 w-4 border-t-2 border-dashed border-muted" />{labels.hold}</span>
        {active && (
          <span className="ml-auto tabular-nums text-foreground">
            {active.label}: {format(active.rules)} · {format(active.hold)}
          </span>
        )}
      </div>
      <div
        ref={setFrame}
        className="relative h-44 w-full touch-none"
        onPointerLeave={() => setHover(undefined)}
        onPointerMove={(e) => {
          if (!geometry) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = (e.clientX - rect.left - PAD.left) / Math.max(1, rect.width - PAD.left - PAD.right);
          setHover(Math.min(points.length - 1, Math.max(0, Math.round(ratio * (points.length - 1)))));
        }}
      >
        {geometry && (
          <svg width={size.width} height={size.height} className="absolute inset-0 overflow-visible" role="img" aria-label={`${labels.rules} · ${labels.hold}`}>
            <path d={`${geometry.rules} L${geometry.x(points.length - 1)},${geometry.floor} L${geometry.x(0)},${geometry.floor} Z`} className="fill-foreground/5" />
            <path d={geometry.hold} fill="none" strokeDasharray="4 4" strokeWidth={1.5} className="stroke-muted" />
            <path d={geometry.rules} fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="stroke-foreground" />
            {hover !== undefined && (
              <>
                <line x1={geometry.x(hover)} x2={geometry.x(hover)} y1={PAD.top} y2={geometry.floor} strokeWidth={1} className="stroke-border" />
                <circle cx={geometry.x(hover)} cy={geometry.y(points[hover].rules)} r={3.5} className="fill-foreground" />
                <circle cx={geometry.x(hover)} cy={geometry.y(points[hover].hold)} r={3} className="fill-panel stroke-muted" strokeWidth={1.5} />
              </>
            )}
          </svg>
        )}
      </div>
    </div>
  );
}

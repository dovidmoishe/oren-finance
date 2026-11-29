"use client";

import { useId, useMemo } from "react";

/** Smooths and samples closes into ridge points across a 100×100 box. Shape only, no scale. */
export function ridgePath(values: number[], samples = 72) {
  const finite = values.filter(Number.isFinite);
  if (finite.length < 3) return null;
  const step = Math.max(1, finite.length / samples);
  const sampled: number[] = [];
  for (let index = 0; index < finite.length; index += step) {
    const from = Math.max(0, Math.floor(index) - 1);
    const window = finite.slice(from, Math.floor(index) + 2);
    sampled.push(window.reduce((sum, value) => sum + value, 0) / window.length);
  }
  sampled.push(finite.at(-1)!);
  const min = Math.min(...sampled);
  const span = Math.max(...sampled) - min || 1;
  const points = sampled.map((value, index) => [
    (index / (sampled.length - 1)) * 100,
    92 - ((value - min) / span) * 62,
  ] as const);
  const rim = points.map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join(" ");
  return { rim, area: `${rim} L100 100 L0 100 Z` };
}

/** A soft lavender ridge drawn from the stock's own closes, behind the stock header. */
export function StockRidge({ values }: { values: number[] }) {
  const id = useId();
  const path = useMemo(() => ridgePath(values), [values]);
  if (!path) return null;
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 -z-1 h-full w-full" preserveAspectRatio="none" viewBox="0 0 100 100">
      <defs>
        <linearGradient id={`${id}-fill`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--brand)" stopOpacity=".2" />
          <stop offset="1" stopColor="var(--brand)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={path.area} fill={`url(#${id}-fill)`} />
      <path d={path.rim} fill="none" stroke="var(--brand)" strokeOpacity=".4" strokeWidth="1.25" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

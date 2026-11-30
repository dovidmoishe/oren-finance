"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/components/ui/utils";
import type { Swatch } from "./brand-data";

/** A color chip that copies its hex value. `compact` is for ramp steps. */
export function CopySwatch({ swatch, compact = false, className }: { swatch: Swatch; compact?: boolean; className?: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1400);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(swatch.hex);
      setCopied(true);
    } catch {
      // Clipboard can be blocked; the hex stays visible to select by hand.
    }
  }

  const Icon = copied ? Check : Copy;
  const label = compact ? swatch.token.replace(/^--/, "") : swatch.name;

  return <button
    aria-label={`Copy ${label} ${swatch.hex}`}
    className={cn("group flex w-full flex-col overflow-hidden rounded-[14px] bg-white text-left shadow-ring transition-shadow hover:shadow-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus", className)}
    onClick={copy}
    type="button"
  >
    <span className={cn("relative flex w-full items-start justify-end p-[10px]", compact ? "h-[64px]" : "h-[112px] at-most-640:h-[88px]", swatch.fill, swatch.dark ? "text-white/85" : "text-paper-900/60")}>
      <Icon aria-hidden className={cn("size-[14px] transition-opacity", copied ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100")} strokeWidth={1.75} />
    </span>
    <span className={cn("grid gap-[2px]", compact ? "px-[10px] py-[8px]" : "px-[14px] py-[12px]")}>
      <span className={cn("font-medium text-valley-ink", compact ? "text-[12px]" : "text-[14px]")}>{swatch.name}</span>
      <span aria-live="polite" className="font-mono text-[11px] uppercase tracking-[.04em] text-paper-600">{copied ? "Copied" : swatch.hex}</span>
      {!compact && swatch.use ? <span className="mt-[2px] text-[12.5px] leading-[1.45] text-paper-600">{swatch.use}</span> : null}
      {!compact ? <span className="mt-[4px] font-mono text-[10.5px] text-paper-500">{swatch.token}</span> : null}
    </span>
  </button>;
}

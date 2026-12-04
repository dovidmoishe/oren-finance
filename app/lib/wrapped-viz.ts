import { Compass, Flame, Gem, Layers, LayoutGrid, Target, Waves, Zap, type LucideIcon } from "lucide-react";
import type { WrappedFees, WrappedPersona, WrappedStats } from "@/types/wrapped";

// Geometry for the data art on Wrapped scenes, shared by the share images (lib/wrapped-art)
// and the in-app story, so a card and its scene draw the same picture from the same data.

/** A small deterministic generator, so a wallet's picture is the same every time it's drawn. */
export function seeded(text: string) {
  let state = 2166136261;
  for (let i = 0; i < text.length; i++) state = Math.imul(state ^ text.charCodeAt(i), 16777619);
  state = (state >>> 0) % 2147483646 || 1;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

export type GalaxyDot = { x: number; y: number; r: number; buy: boolean };

/** Most dots drawn; past this each dot stands for more than one trade. */
const GALAXY_MAX = 600;

/**
 * One dot per trade on a sunflower spiral inside a unit circle (x, y in -1..1), buys and sells
 * mixed in their real proportion. A few trades make a few big dots; hundreds make a galaxy.
 */
export function galaxy(stats: Pick<WrappedStats, "trades" | "buys">, seed: string): { dots: GalaxyDot[]; perDot: number } {
  const perDot = Math.max(1, Math.ceil(stats.trades / GALAXY_MAX));
  const count = Math.max(1, Math.round(stats.trades / perDot));
  const buys = Math.round((stats.buys / Math.max(1, stats.trades)) * count);
  const random = seeded(seed);
  // Shuffle which dots are buys so the colours mix instead of forming rings.
  const sides = Array.from({ length: count }, (_, index) => index < buys);
  for (let i = sides.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [sides[i], sides[j]] = [sides[j], sides[i]];
  }
  const step = 1 / Math.sqrt(count + 1);
  const size = Math.min(0.16, step * 0.42);
  const dots = sides.map((buy, index) => {
    const angle = index * 2.399963;
    const radius = Math.min(0.96, step * Math.sqrt(index + 0.5) * (0.92 + random() * 0.16));
    return { x: radius * Math.cos(angle), y: radius * Math.sin(angle), r: size * (0.75 + random() * 0.5), buy };
  });
  return { dots, perDot };
}

/** A crowd of 100 for a "top X%" rank: which are ahead of or level with this wallet. */
export function crowd(topPct: number) {
  const lit = Math.min(100, Math.max(1, Math.round(topPct)));
  return Array.from({ length: 100 }, (_, index) => ({ lit: index < lit, me: index === lit - 1 }));
}

/** Most dots drawn for fees; past this each dot stands for several transactions. */
const FEE_MAX = 300;

/** One dot per transaction the wallet paid for, the failed ones last. */
export function feeDots(fees: WrappedFees) {
  const perDot = Math.max(1, Math.ceil(fees.transactions / FEE_MAX));
  const count = Math.max(1, Math.ceil(fees.transactions / perDot));
  const failed = fees.failed ? Math.max(1, Math.round(fees.failed / perDot)) : 0;
  return { perDot, dots: Array.from({ length: count }, (_, index) => ({ failed: index >= count - failed })) };
}

/** Columns for a dot grid of `count` that stays roughly square. */
export function gridColumns(count: number, max = 20) {
  return Math.min(max, Math.max(1, Math.ceil(Math.sqrt(count))));
}

/** Trades per month, real when the card has them, else just the busiest month lit. */
export function monthBars(stats: Pick<WrappedStats, "monthly" | "busiestMonth">) {
  const busiest = stats.busiestMonth?.month;
  if (stats.monthly?.length === 12) {
    const max = Math.max(1, ...stats.monthly);
    return stats.monthly.map((count, index) => ({ height: count ? 0.06 + 0.94 * (count / max) : 0.03, lit: index + 1 === busiest, count }));
  }
  return Array.from({ length: 12 }, (_, index) => ({ height: index + 1 === busiest ? 1 : 0.22, lit: index + 1 === busiest, count: index + 1 === busiest ? (stats.busiestMonth?.trades ?? 0) : null }));
}

/** Which clock the scene shows: the 24-hour dial for night owls, the week for weekenders. */
export function clockMode(stats: Pick<WrappedStats, "nightShare" | "weekendShare">) {
  return stats.nightShare >= stats.weekendShare ? "night" : "weekend";
}

export const WEEKDAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

export const PERSONA_ICON: Record<WrappedPersona, LucideIcon> = {
  diamond_hands: Gem,
  day_trader: Zap,
  swing_trader: Waves,
  conviction: Target,
  degen: Flame,
  collector: LayoutGrid,
  stacker: Layers,
  explorer: Compass,
};

type GlyphPart = ["path", { d: string }] | ["circle", { cx: number; cy: number; r: number }] | ["rect", { x: number; y: number; width: number; height: number; rx: number }];

/**
 * The same emblems as `PERSONA_ICON`, as Lucide's 24 × 24 geometry (ISC licence), for the
 * share images: Satori draws plain SVG but can't render the React components.
 */
export const PERSONA_GLYPH: Record<WrappedPersona, GlyphPart[]> = {
  diamond_hands: [
    ["path", { d: "M10.5 3 8 9l4 13 4-13-2.5-6" }],
    ["path", { d: "M17 3a2 2 0 0 1 1.6.8l3 4a2 2 0 0 1 .013 2.382l-7.99 10.986a2 2 0 0 1-3.247 0l-7.99-10.986A2 2 0 0 1 2.4 7.8l2.998-3.997A2 2 0 0 1 7 3z" }],
    ["path", { d: "M2 9h20" }],
  ],
  day_trader: [["path", { d: "M15.914 4a1.5 1.5 0 00-2.474-1.561l-9 9A1.5 1.5 0 005.5 14h4.002a.5.5 0 01.471.666L8.086 20a1.5 1.5 0 002.475 1.56l9-9A1.5 1.5 0 0018.5 10h-3.997a.5.5 0 01-.472-.667z" }]],
  swing_trader: [
    ["path", { d: "M2 5q2.5 2 5 0t5 0 5 0 5 0" }],
    ["path", { d: "M2 12q2.5 2 5 0t5 0 5 0 5 0" }],
    ["path", { d: "M2 19q2.5 2 5 0t5 0 5 0 5 0" }],
  ],
  conviction: [
    ["circle", { cx: 12, cy: 12, r: 10 }],
    ["circle", { cx: 12, cy: 12, r: 6 }],
    ["circle", { cx: 12, cy: 12, r: 2 }],
  ],
  degen: [["path", { d: "M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4" }]],
  collector: [
    ["rect", { x: 3, y: 3, width: 7, height: 7, rx: 1 }],
    ["rect", { x: 14, y: 3, width: 7, height: 7, rx: 1 }],
    ["rect", { x: 14, y: 14, width: 7, height: 7, rx: 1 }],
    ["rect", { x: 3, y: 14, width: 7, height: 7, rx: 1 }],
  ],
  stacker: [
    ["path", { d: "M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z" }],
    ["path", { d: "M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12" }],
    ["path", { d: "M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17" }],
  ],
  explorer: [
    ["circle", { cx: 12, cy: 12, r: 10 }],
    ["path", { d: "m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z" }],
  ],
};

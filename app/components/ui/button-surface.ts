/**
 * Oren's button, described once for the web app and the mobile app: the variant, size and
 * shape names, the corner radius, the press, and how each surface is shaded. Plain TypeScript
 * with no imports, so the mobile app reads this file as is. The web Button renders it through
 * Tailwind classes on the theme's CSS variables; the mobile Button builds React Native styles
 * from `buttonSurface`.
 */

export type ButtonVariant = "white" | "black" | "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg" | "xl" | "icon";
export type ButtonShape = "rounded" | "pill";

/** `rounded` (10px corners) is the default everywhere; `pill` is for round icon and toolbar buttons. */
export const BUTTON_RADIUS: Record<ButtonShape, number> = { rounded: 10, pill: 9999 };

/** A small press: scale to 97% over 150ms on a fast ease-out. */
export const BUTTON_PRESS = { scale: 0.97, durationMs: 150, easing: [0.23, 1, 0.32, 1] as const };

export interface Shadow {
  inset?: boolean;
  x: number;
  y: number;
  blur: number;
  spread: number;
  color: string;
}

export interface ButtonSurface {
  /** A top-to-bottom shade; absent for flat surfaces. */
  shade?: { top: string; bottom: string };
  /** Solid fill when there is no shade; absent for ghost buttons. */
  fill?: string;
  shadows: Shadow[];
}

export interface ButtonColors {
  /** The ink fill of filled buttons (`--primary` on the web, `--ink` on mobile). */
  ink: string;
  /** The raised button's fill (`--panel`). */
  panel: string;
  /** The raised button's ring in dark mode (`--border-strong`). */
  borderStrong: string;
  danger: string;
  dark: boolean;
}

/**
 * Quiet, tactile surfaces: a hairline ring and a small drop instead of a border, and on
 * filled buttons a soft top-to-bottom shade with a pale top edge.
 */
export function buttonSurface(variant: ButtonVariant, colors: ButtonColors): ButtonSurface {
  switch (variant) {
    case "black":
    case "primary":
      return {
        shade: { top: mixWithWhite(colors.ink, 0.14), bottom: colors.ink },
        shadows: [
          { inset: true, x: 0, y: 1, blur: 0, spread: 0, color: "rgba(255,255,255,0.14)" },
          { x: 0, y: 0, blur: 0, spread: 1, color: colors.ink },
          { x: 0, y: 1, blur: 2, spread: 0, color: "rgba(23,23,23,0.4)" },
          { x: 0, y: 6, blur: 12, spread: -4, color: "rgba(23,23,23,0.45)" },
        ],
      };
    case "danger":
      return {
        shade: { top: mixWithWhite(colors.danger, 0.16), bottom: colors.danger },
        shadows: [
          { inset: true, x: 0, y: 1, blur: 0, spread: 0, color: "rgba(255,255,255,0.3)" },
          { x: 0, y: 0, blur: 0, spread: 1, color: colors.danger },
          { x: 0, y: 1, blur: 2, spread: 0, color: withAlpha(colors.danger, 0.45) },
        ],
      };
    case "white":
    case "secondary":
      return {
        fill: colors.panel,
        shadows: colors.dark
          ? [
              { inset: true, x: 0, y: 1, blur: 0, spread: 0, color: "rgba(255,255,255,0.05)" },
              { x: 0, y: 0, blur: 0, spread: 0.5, color: colors.borderStrong },
              { x: 0, y: 1, blur: 2, spread: 0, color: "rgba(0,0,0,0.5)" },
            ]
          : [
              { x: 0, y: 0, blur: 0, spread: 1, color: "rgba(23,23,23,0.08)" },
              { x: 0, y: 1, blur: 2, spread: 0, color: "rgba(23,23,23,0.12)" },
            ],
      };
    case "ghost":
      return { shadows: [] };
  }
}

/** CSS `box-shadow` syntax, which React Native's `boxShadow` style also takes. */
export function boxShadow(shadows: Shadow[]): string {
  return shadows
    .map((s) => `${s.inset ? "inset " : ""}${s.x}px ${s.y}px ${s.blur}px ${s.spread}px ${s.color}`)
    .join(", ");
}

/** `#rrggbb` mixed toward white by `share` (0 to 1), as `color-mix(in srgb, color, #fff share)`. */
export function mixWithWhite(hex: string, share: number): string {
  const [r, g, b] = channels(hex);
  const mix = (c: number) => Math.round(c + (255 - c) * share);
  return `#${[mix(r), mix(g), mix(b)].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = channels(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

function channels(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  const full = value.length === 3 ? [...value].map((c) => c + c).join("") : value.slice(0, 6);
  if (!/^[0-9a-f]{6}$/i.test(full)) throw new Error(`Expected a #rrggbb color, got ${hex}`);
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

import type { Metadata, MetadataRoute } from "next";

/** Page ground used on marketing pages and the app icon. Splash and browser chrome use the same color. */
export const THEME_COLOR = "#f9f9f7";

export const MANIFEST_NAME = "Oren: Tokenized Stock Research";
export const MANIFEST_SHORT_NAME = "Oren";
export const MANIFEST_DESCRIPTION =
  "AI research for tokenized stocks on Solana. Review trades in your wallet. Agent trading inside limits you set is rolling out with a waitlist.";

/**
 * Same identity the browser already computed from start_url. Setting it
 * explicitly keeps an installed copy stable if the launch path changes later.
 */
export const MANIFEST_ID = "/app";

export const appleWebApp = {
  capable: true,
  title: MANIFEST_SHORT_NAME,
  statusBarStyle: "default",
} as const satisfies NonNullable<Metadata["appleWebApp"]>;

const anyIcon = (src: string, size: number): NonNullable<MetadataRoute.Manifest["icons"]>[number] => ({
  src,
  sizes: `${size}x${size}`,
  type: "image/png",
  purpose: "any",
});

const maskableIcon = (size: number): NonNullable<MetadataRoute.Manifest["icons"]>[number] => ({
  src: `/icon-maskable-${size}.png`,
  sizes: `${size}x${size}`,
  type: "image/png",
  purpose: "maskable",
});

const shortcutIcon = anyIcon("/icon-192.png", 192);

type Shortcut = { name: string; description: string; url: string };

/** Public routes. Markets and the calendar render without an account; autonomous is the waitlist. */
const SHORTCUTS: Shortcut[] = [
  { name: "Markets", description: "Browse tokenized stocks on Solana.", url: "/app/markets" },
  { name: "Calendar", description: "Market hours and economic releases.", url: "/app/calendar" },
  { name: "Autonomous", description: "Join the waitlist for agent trading inside limits you set.", url: "/autonomous" },
];

type Shot = { src: string; width: number; height: number; formFactor: "wide" | "narrow"; label: string };

/** Real pages captured from oren.finance. Wide for desktop install, narrow for phone. */
const SCREENSHOTS: Shot[] = [
  { src: "/pwa/markets-wide.webp", width: 1280, height: 800, formFactor: "wide", label: "Tokenized stock markets" },
  { src: "/pwa/calendar-wide.webp", width: 1280, height: 800, formFactor: "wide", label: "Market calendar" },
  { src: "/pwa/autonomous-wide.webp", width: 1280, height: 800, formFactor: "wide", label: "Autonomous trading waitlist" },
  { src: "/pwa/markets-narrow.webp", width: 780, height: 1688, formFactor: "narrow", label: "Tokenized stock markets" },
  { src: "/pwa/calendar-narrow.webp", width: 780, height: 1688, formFactor: "narrow", label: "Market calendar" },
];

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: MANIFEST_ID,
    name: MANIFEST_NAME,
    short_name: MANIFEST_SHORT_NAME,
    description: MANIFEST_DESCRIPTION,
    categories: ["finance", "productivity"],
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: THEME_COLOR,
    theme_color: THEME_COLOR,
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      anyIcon("/icon-192.png", 192),
      anyIcon("/icon-512.png", 512),
      maskableIcon(192),
      maskableIcon(512),
    ],
    shortcuts: SHORTCUTS.map((shortcut) => ({ ...shortcut, icons: [shortcutIcon] })),
    screenshots: SCREENSHOTS.map((shot) => ({
      src: shot.src,
      sizes: `${shot.width}x${shot.height}`,
      type: "image/webp",
      form_factor: shot.formFactor,
      label: shot.label,
    })),
  };
}

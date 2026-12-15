/** Brand kit data. Hex values mirror the light tokens in app/styles/theme.css; keep them in sync. */

export type Swatch = { name: string; token: string; hex: string; fill: string; use?: string; dark?: boolean };

export const VALLEY: Swatch[] = [
  { name: "Mist", token: "--valley-mist", hex: "#fefbf5", fill: "bg-valley-mist", use: "Fades and post grounds" },
  { name: "Sky", token: "--valley-sky", hex: "#fdcda2", fill: "bg-valley-sky", use: "Sunset sky" },
  { name: "Sun", token: "--valley-sun", hex: "#fdd793", fill: "bg-valley-sun", use: "Light and glow" },
  { name: "Bloom", token: "--valley-bloom", hex: "#f4bfae", fill: "bg-valley-bloom", use: "Clouds and flowers" },
  { name: "Lavender", token: "--valley-lavender", hex: "#afa7ca", fill: "bg-valley-lavender", use: "Mountains and fields" },
  { name: "Meadow", token: "--valley-meadow", hex: "#8e8a3c", fill: "bg-valley-meadow", use: "Grass and hills", dark: true },
  { name: "Pine", token: "--valley-pine", hex: "#585d35", fill: "bg-valley-pine", use: "Trees and shade", dark: true },
];

export const CORE: Swatch[] = [
  { name: "Ink", token: "--paper-900", hex: "#13100c", fill: "bg-paper-900", use: "Text and buttons", dark: true },
  { name: "Paper", token: "--paper-50", hex: "#fcfaf7", fill: "bg-paper-50", use: "Page ground" },
  { name: "Lilac", token: "--lilac-600", hex: "#6e5ba1", fill: "bg-lilac-600", use: "The one accent", dark: true },
];

// Full class names so Tailwind can see them.
const LILAC_FILLS: Record<string, string> = {
  "50": "bg-lilac-50", "100": "bg-lilac-100", "200": "bg-lilac-200", "300": "bg-lilac-300", "400": "bg-lilac-400",
  "500": "bg-lilac-500", "600": "bg-lilac-600", "700": "bg-lilac-700", "800": "bg-lilac-800", "900": "bg-lilac-900",
};
const PAPER_FILLS: Record<string, string> = {
  "50": "bg-paper-50", "100": "bg-paper-100", "200": "bg-paper-200", "300": "bg-paper-300", "400": "bg-paper-400",
  "500": "bg-paper-500", "600": "bg-paper-600", "700": "bg-paper-700", "800": "bg-paper-800", "900": "bg-paper-900",
};

export const LILAC: Swatch[] = [
  ["50", "#f7f5ff"], ["100", "#eee9ff"], ["200", "#ded6fb"], ["300", "#c8bdef"], ["400", "#ab9ddb"],
  ["500", "#8b79bf"], ["600", "#6e5ba1"], ["700", "#574683"], ["800", "#3e3062"], ["900", "#241b3b"],
].map(([step, hex]) => ({ name: step, token: `--lilac-${step}`, hex, fill: LILAC_FILLS[step], dark: Number(step) >= 500 }));

export const PAPER: Swatch[] = [
  ["50", "#fcfaf7"], ["100", "#f5f2ed"], ["200", "#eae5df"], ["300", "#d9d3cb"], ["400", "#bab3aa"],
  ["500", "#958e84"], ["600", "#746c62"], ["700", "#534c43"], ["800", "#322d26"], ["900", "#13100c"],
].map(([step, hex]) => ({ name: step, token: `--paper-${step}`, hex, fill: PAPER_FILLS[step], dark: Number(step) >= 500 }));

export const SIGNAL: Swatch[] = [
  { name: "Up", token: "--positive", hex: "#197744", fill: "bg-positive", use: "A price went up. Nothing else.", dark: true },
  { name: "Down", token: "--negative", hex: "#c42f35", fill: "bg-negative", use: "A price went down. Nothing else.", dark: true },
  { name: "Warning", token: "--warning", hex: "#854d0e", fill: "bg-warning", use: "Amber-brown, always with an icon", dark: true },
];

export const PAINTINGS = [
  { name: "Valley", src: "/oren-editorial-landscape-hero.webp", use: "Landing, token page" },
  { name: "Garden", src: "/agents-coastal-garden-hero.webp", use: "Agents page" },
  { name: "Meadow", src: "/landing/autonomous-meadow.webp", use: "Autonomous" },
  { name: "Lake", src: "/oren-error-landscape.png", use: "Error page" },
] as const;

export const DOWNLOADS = [
  { label: "Mascot", format: "SVG", href: "/oren-mark.svg", file: "oren-mark.svg" },
  { label: "App icon", format: "PNG 512", href: "/icon-512.png", file: "oren-app-icon-512.png" },
  { label: "Mascot", format: "PNG 120", href: "/oren-email-mark.png", file: "oren-mark-120.png" },
] as const;

// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import sharp from "sharp";
import { expect, it } from "vitest";
import manifest, { MANIFEST_DESCRIPTION, MANIFEST_ID, MANIFEST_NAME, MANIFEST_SHORT_NAME, THEME_COLOR, appleWebApp } from "@/app/manifest";
import { loadNextConfig } from "./support/next-config";

const app = manifest();

it("names the installed app and says agent trading is on a waitlist", () => {
  expect(app.name).toBe(MANIFEST_NAME);
  expect(app.name).toBe("Oren: Tokenized Stock Research");
  expect(app.short_name).toBe(MANIFEST_SHORT_NAME);
  expect(app.short_name).toBe("Oren");
  expect(app.description).toBe(MANIFEST_DESCRIPTION);
  expect(app.description?.startsWith("AI research")).toBe(true);
  expect(app.description).toMatch(/waitlist/);
  expect(app.description).not.toMatch(/let your connected agent trade/);

  const copy = [app.name, app.short_name, app.description, ...(app.shortcuts ?? []).flatMap((shortcut) => [shortcut.name, shortcut.description]), ...(app.screenshots ?? []).map((shot) => shot.label)].join("\n");
  expect(copy).not.toMatch(/—|–/);
  expect(copy).not.toMatch(/\blive\b/i);
  expect(copy).not.toMatch(/\bfree\b/i);
  expect(copy).not.toMatch(/jupiter|birdeye|coingecko/i);
});

it("keeps a stable id, install display, and the brand colors", () => {
  expect(app.id).toBe(MANIFEST_ID);
  expect(app.id).toBe(app.start_url);
  expect(app.scope).toBe("/");
  expect(app.display).toBe("standalone");
  expect(app.categories).toEqual(["finance", "productivity"]);
  expect(app.background_color).toBe(THEME_COLOR);
  expect(app.theme_color).toBe("#f9f9f7");
  expect(app.prefer_related_applications).toBeUndefined();
  expect(appleWebApp).toEqual({ capable: true, title: "Oren", statusBarStyle: "default" });
});

it("points shortcuts at public routes that exist", () => {
  const urls = (app.shortcuts ?? []).map((shortcut) => shortcut.url);
  expect(urls).toEqual(["/app/markets", "/app/calendar", "/autonomous"]);
  for (const url of urls) {
    const page = new URL(`../../app${url}/page.tsx`, import.meta.url);
    expect(existsSync(page), url).toBe(true);
    expect(url.startsWith(app.scope ?? "/")).toBe(true);
  }
});

it("ships a maskable icon inset inside the safe circle, and separate any-purpose icons", () => {
  const purposes = (app.icons ?? []).map((icon) => `${icon.src} ${icon.purpose}`);
  expect(purposes).toContain("/icon-maskable-512.png maskable");
  expect(purposes).toContain("/icon-maskable-192.png maskable");
  expect(purposes).toContain("/icon-512.png any");
  expect(purposes).not.toContain("/icon-512.png maskable");
});

it("keeps maskable artwork inside the safe zone on the brand ground", async () => {
  for (const size of [192, 512]) {
    const file = new URL(`../../public/icon-maskable-${size}.png`, import.meta.url);
    const full = new URL(`../../public/icon-${size}.png`, import.meta.url);
    const padded = await contentRadius(file);
    const bleed = await contentRadius(full);
    const meta = await sharp(readFileSync(file)).metadata();
    expect(meta.hasAlpha, `${size}`).toBe(false);
    expect(padded.max / size, `${size} safe zone`).toBeGreaterThan(0.25);
    expect(padded.max / size, `${size} safe zone`).toBeLessThanOrEqual(0.34);
    expect(padded.max / size).toBeLessThan(bleed.max / size);
    expect(padded.corner).toEqual([249, 249, 247]);
  }
});

it("lists screenshots whose files match the declared size", async () => {
  expect(app.screenshots?.length).toBeGreaterThan(0);
  const factors = new Set((app.screenshots ?? []).map((shot) => shot.form_factor));
  expect(factors).toEqual(new Set(["wide", "narrow"]));
  for (const shot of app.screenshots ?? []) {
    const [width, height] = (shot.sizes ?? "").split("x").map(Number);
    const meta = await sharp(readFileSync(new URL(`../../public${shot.src}`, import.meta.url))).metadata();
    expect(meta.format, shot.src).toBe("webp");
    expect(meta.width, shot.src).toBe(width);
    expect(meta.height, shot.src).toBe(height);
  }
});

it("rewrites /manifest.json to the generated manifest in dev and production", async () => {
  const production = await loadNextConfig({ NODE_ENV: "production" });
  const dev = await loadNextConfig({ NODE_ENV: "development", OREN_DEV_API_PROXY_URL: "https://api.example.test/api" });
  for (const config of [production, dev]) {
    const rewrites = await config.rewrites!();
    const list = Array.isArray(rewrites) ? rewrites : rewrites.afterFiles;
    expect(list).toContainEqual({ source: "/manifest.json", destination: "/manifest.webmanifest" });
  }
  const devList = await dev.rewrites!();
  expect(Array.isArray(devList) ? devList : devList.afterFiles).toContainEqual({
    source: "/api/:path*",
    destination: "https://api.example.test/api/:path*",
  });
});

async function contentRadius(file: URL) {
  const { data, info } = await sharp(readFileSync(file)).raw().toBuffer({ resolveWithObject: true });
  const width = info.width;
  const height = info.height;
  const centerX = (width - 1) / 2;
  const centerY = (height - 1) / 2;
  let max = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * info.channels;
      const distance = Math.max(Math.abs(data[index] - 249), Math.abs(data[index + 1] - 249), Math.abs(data[index + 2] - 247));
      if (distance <= 8) continue;
      max = Math.max(max, Math.hypot(x - centerX, y - centerY));
    }
  }
  return { max, corner: [data[0], data[1], data[2]] };
}

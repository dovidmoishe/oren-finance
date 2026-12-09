// @vitest-environment node
import { readdirSync } from "node:fs";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { beforeAll, describe, expect, it } from "vitest";
import { loadNextConfig } from "./support/next-config";

type Rule = { source: string; headers: Array<{ key: string; value: string }> };
let rules: Rule[] = [];

beforeAll(async () => {
  const config = await loadNextConfig({ NODE_ENV: "production" });
  rules = (await config.headers!()) as Rule[];
});

/** The value Next would send for this path: the last matching rule wins. */
function header(path: string, name: string) {
  return rules
    .filter((rule) => getPathMatch(rule.source)(path))
    .flatMap((rule) => rule.headers)
    .filter((entry) => entry.key === name)
    .at(-1)?.value;
}

describe("public cache headers", () => {
  it("gives versioned public videos and posters a year-long immutable policy", () => {
    for (const path of ["/videos/oren-morning-brief-v8-poster.png", "/videos/oren-morning-brief-v8.mp4", "/videos/nested/film-v2.mp4"]) {
      expect(header(path, "Cache-Control")).toBe("public, max-age=31536000, immutable");
      expect(header(path, "Content-Security-Policy")).toBeTruthy();
    }
  });

  it("revalidates unhashed root images, landing assets, changelog screenshots and install screenshots after an hour", () => {
    const publicDir = new URL("../../public/", import.meta.url);
    const root = readdirSync(publicDir).filter((file) => /\.(svg|png|webp)$/.test(file));
    const screenshots = readdirSync(new URL("changelog/", publicDir)).filter((file) => file.endsWith(".webp"));
    const installShots = readdirSync(new URL("pwa/", publicDir)).filter((file) => file.endsWith(".webp"));
    for (const path of [...root.map((file) => `/${file}`), ...screenshots.map((file) => `/changelog/${file}`), ...installShots.map((file) => `/pwa/${file}`), "/landing/trading-steps/pick-stocks-v2.webp"]) {
      expect(header(path, "Cache-Control"), path).toBe("public, max-age=3600, must-revalidate");
      expect(header(path, "Content-Security-Policy")).toBeTruthy();
    }
  });

  it("leaves HTML, API rewrites and hashed static files to Next's own policy", () => {
    for (const path of ["/", "/changelog", "/changelog/stock-charts-upgrade", "/changelog/transfer-stablecoins-and-stocks", "/app/markets", "/api/stocks/charts", "/api/stocks/nvidia/analysis", "/_next/static/chunks/app-123.js"]) {
      expect(header(path, "Cache-Control"), path).toBeUndefined();
      expect(header(path, "Content-Security-Policy")).toBeTruthy();
    }
  });
});

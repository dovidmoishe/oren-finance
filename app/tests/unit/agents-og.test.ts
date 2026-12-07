// @vitest-environment node
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { afterAll, describe, expect, it, vi } from "vitest";

const imageUrl = new URL("../../app/agents/opengraph-image.png", import.meta.url);
const altUrl = new URL("../../app/agents/opengraph-image.alt.txt", import.meta.url);

describe("agents page social preview", () => {
  afterAll(() => vi.unstubAllEnvs());

  it("uses the pastoral artwork at the large-card size", async () => {
    const png = readFileSync(imageUrl);
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(png.length).toBeLessThan(5 * 1024 * 1024);
    const meta = await sharp(png).metadata();
    expect(meta).toMatchObject({ format: "png", width: 1200, height: 630 });

    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width, height, channels } = info;
    let samples = 0;
    let ink = 0;
    let grass = 0;
    let nearBlack = 0;
    for (let y = 0; y < height; y += 3) {
      for (let x = 0; x < width; x += 3) {
        const index = (y * width + x) * channels;
        const [red, green, blue] = [data[index], data[index + 1], data[index + 2]];
        samples += 1;
        if (red < 28 && green < 28 && blue < 28) nearBlack += 1;
        if (x < width * 0.42 && red < 70 && green < 75 && blue < 70) ink += 1;
        if (x > width * 0.68 && green > red + 6 && green > 80 && green < 200 && blue < green) grass += 1;
      }
    }
    expect(ink, "headline ink").toBeGreaterThan(30);
    expect(grass, "grass in the landscape").toBeGreaterThan(40);
    expect(nearBlack / samples, "image is mostly dark").toBeLessThan(0.05);

    const alt = readFileSync(altUrl, "utf8");
    expect(alt).toBe("Oren for AI agents: research, portfolio, and agent trading.");
    expect(alt).not.toContain("\n");
  });

  it("keeps the production canonical url and a large summary card", async () => {
    vi.stubEnv("NEXT_PUBLIC_DEPLOYMENT_ENV", "production");
    const { metadata } = await import("@/app/agents/page");
    // The root layout's title template adds " — Oren"; Next fills og:title and the
    // Twitter title and description from the page's title and description.
    expect(metadata.title).toBe("Connect your agent");
    expect(metadata.description).toMatch(/Research stocks, understand your portfolio, and trade/);
    expect(metadata.description).toMatch(/Claude, Cursor, Codex or Grok Bot/);
    expect(metadata.alternates?.canonical).toBe("/agents");
    expect(metadata.openGraph).toMatchObject({ url: "/agents", type: "website" });
    expect(metadata.openGraph).not.toHaveProperty("images");
    expect(metadata.twitter).toMatchObject({ card: "summary_large_image" });
    expect(metadata.twitter).not.toHaveProperty("images");
  });
});

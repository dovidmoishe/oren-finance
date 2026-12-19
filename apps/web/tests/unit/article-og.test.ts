import sharp from "sharp";
import { expect, it } from "vitest";
import { ARTICLE_OG_SIZE, headlineSize, renderArticleCard } from "@/lib/article-og";

it("draws the headline in ink on the left and a painting on the right", async () => {
  const response = await renderArticleCard({ kind: "Changelog", title: "Three stocks from your X timeline", date: "December 11, 2026", slug: "x-stock-cards" });
  expect(response.headers.get("content-type")).toContain("image/png");
  const png = Buffer.from(await response.arrayBuffer());
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  expect(info).toMatchObject({ width: ARTICLE_OG_SIZE.width, height: ARTICLE_OG_SIZE.height });

  let ink = 0;
  let paint = 0;
  let samples = 0;
  for (let y = 120; y < info.height - 120; y += 4) {
    for (let x = 0; x < info.width; x += 4) {
      const index = (y * info.width + x) * info.channels;
      const [red = 0, green = 0, blue = 0] = [data[index], data[index + 1], data[index + 2]];
      if (x < 600 && red < 40 && green < 40 && blue < 40) ink += 1;
      if (x > 720) {
        samples += 1;
        if (Math.max(red, green, blue) - Math.min(red, green, blue) > 40) paint += 1;
      }
    }
  }
  expect(ink, "headline ink on the left").toBeGreaterThan(200);
  expect(paint / samples, "painted colour on the right").toBeGreaterThan(0.3);
}, 30_000);

it("never sets a longer headline larger than a shorter one", () => {
  const sizes = Array.from({ length: 120 }, (_, length) => headlineSize("x".repeat(length)));
  expect(sizes.every((size, index) => index === 0 || size <= (sizes[index - 1] ?? size))).toBe(true);
  expect(headlineSize("x".repeat(110))).toBeLessThan(headlineSize("x".repeat(20)));
});

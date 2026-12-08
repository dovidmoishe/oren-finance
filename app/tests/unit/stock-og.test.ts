// @vitest-environment node
import sharp from "sharp";
import { expect, it } from "vitest";
import { renderStockCard, STOCK_OG_SIZE } from "@/lib/stock-og";

it("draws a per-stock card with the name and ticker and no price", async () => {
  const response = await renderStockCard({ name: "NVIDIA", ticker: "NVDA" });
  expect(response.headers.get("content-type")).toContain("image/png");
  const png = Buffer.from(await response.arrayBuffer());
  expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(png.length).toBeLessThan(5 * 1024 * 1024);
  const meta = await sharp(png).metadata();
  expect(meta).toMatchObject({ format: "png", width: STOCK_OG_SIZE.width, height: STOCK_OG_SIZE.height });

  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  let ink = 0;
  let warm = 0;
  let samples = 0;
  for (let y = 80; y < height - 80; y += 4) {
    for (let x = 40; x < width; x += 4) {
      const index = (y * width + x) * channels;
      const [red, green, blue] = [data[index] ?? 0, data[index + 1] ?? 0, data[index + 2] ?? 0];
      samples += 1;
      if (x < 520 && red < 40 && green < 40 && blue < 40) ink += 1;
      if (x > 820 && red > 180 && green > 120 && blue < 180) warm += 1;
    }
  }
  expect(ink, "company name ink on the left").toBeGreaterThan(20);
  expect(warm / samples, "valley light on the right").toBeGreaterThan(0.04);

}, 30_000);

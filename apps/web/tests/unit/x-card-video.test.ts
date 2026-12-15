import { spawnSync } from "node:child_process";
import sharp, { type Color, type Sharp } from "sharp";
import { describe, expect, it } from "vitest";
import { encodeCardVideo } from "@/lib/x-card-video";

const hasEncoder = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;

async function png(image: Sharp): Promise<ArrayBuffer> {
  const bytes = await image.png().toBuffer();
  return new Uint8Array(bytes).buffer;
}

const solid = (width: number, height: number, background: Color, channels: 3 | 4 = 3) => sharp({ create: { width, height, channels, background } });

describe.skipIf(!hasEncoder)("card reveal video", () => {
  it("opens the pack, flips the personalized face and keeps it moving through the reading hold", async () => {
    const video = await encodeCardVideo(await png(solid(1140, 1596, "#00ff00")));

    const probe = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", "pipe:0"], { input: video });
    expect(probe.stdout.toString().trim()).toBe("1080,1350");

    // A solid test face makes its moving silhouette measurable independently of user content.
    const frames = spawnSync("ffmpeg", ["-v", "error", "-i", "pipe:0", "-an", "-vf", "select='eq(n,0)+eq(n,60)+eq(n,90)+eq(n,150)+eq(n,179)',scale=72:90", "-vsync", "0", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"], { input: video });
    expect(frames.status, frames.stderr.toString()).toBe(0);
    const frameBytes = 72 * 90 * 3;
    expect(frames.stdout.length).toBe(5 * frameBytes);
    const silhouette = (index: number) => {
      const pixels = frames.stdout.subarray(index * frameBytes, (index + 1) * frameBytes);
      const mask: boolean[] = [];
      for (let offset = 0; offset < pixels.length; offset += 3) mask.push(pixels[offset + 1] > 200 && pixels[offset] < 45 && pixels[offset + 2] < 45);
      return mask;
    };
    const [sealed, turning, front, tilted, final] = [0, 1, 2, 3, 4].map(silhouette);
    const area = (mask: boolean[]) => mask.filter(Boolean).length;
    expect(area(sealed)).toBe(0);
    expect(area(turning)).toBeGreaterThan(500);
    expect(area(turning)).toBeLessThan(area(front) * 0.75);
    expect(area(final)).toBeGreaterThan(3000);
    expect(front.filter((pixel, i) => pixel !== tilted[i]).length).toBeGreaterThan(160);
  }, 60_000);

  it("puts the caption strip under the card when overlays are given", async () => {
    const face = await png(solid(1140, 1596, "#00ff00"));
    const glow = await png(solid(1080, 1350, { r: 175, g: 167, b: 202, alpha: 0.6 }, 4));
    // A solid magenta caption makes its placement measurable.
    const caption = await png(solid(1080, 160, { r: 255, g: 0, b: 255, alpha: 1 }, 4));
    const video = await encodeCardVideo(face, { glow, caption, glowKey: "test-rare" });

    const frame = spawnSync("ffmpeg", ["-v", "error", "-ss", "5", "-i", "pipe:0", "-frames:v", "1", "-vf", "scale=108:135", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"], { input: video });
    expect(frame.status, frame.stderr.toString()).toBe(0);
    const pixel = (x: number, y: number) => [...frame.stdout.subarray((y * 108 + x) * 3, (y * 108 + x) * 3 + 3)];
    const [r, g, b] = pixel(54, 130);
    expect(r > 200 && g < 60 && b > 200, `caption strip at the bottom, got ${[r, g, b]}`).toBe(true);
    expect(pixel(54, 60)[1], "the card face stays above the caption").toBeGreaterThan(200);
  }, 60_000);
});

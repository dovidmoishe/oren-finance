import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import sharp from "sharp";
import { encodeCardVideo } from "../lib/x-card-video.ts";

const hasEncoder = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;
test("the MP4 opens the pack, flips the personalized face and keeps it in motion through the reading hold", { skip: !hasEncoder }, async () => {
  const face = await sharp({
    create: { width: 1140, height: 1596, channels: 3, background: "#00ff00" },
  }).png().toBuffer();
  const video = await encodeCardVideo(face.buffer.slice(face.byteOffset, face.byteOffset + face.byteLength));

  const probe = spawnSync("ffprobe", [
    "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", "pipe:0",
  ], { input: video });
  assert.equal(probe.stdout.toString().trim(), "1080,1350");

  // A solid test face makes its moving silhouette measurable independently of user content.
  const frames = spawnSync("ffmpeg", [
    "-v", "error", "-i", "pipe:0", "-an",
    "-vf", "select='eq(n,0)+eq(n,60)+eq(n,90)+eq(n,150)+eq(n,179)',scale=72:90",
    "-vsync", "0", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1",
  ], { input: video });
  assert.equal(frames.status, 0, frames.stderr.toString());
  const frameBytes = 72 * 90 * 3;
  assert.equal(frames.stdout.length, 5 * frameBytes);
  function silhouette(index) {
    const pixels = frames.stdout.subarray(index * frameBytes, (index + 1) * frameBytes);
    const mask = [];
    for (let offset = 0; offset < pixels.length; offset += 3) {
      mask.push(pixels[offset + 1] > 200 && pixels[offset] < 45 && pixels[offset + 2] < 45);
    }
    return mask;
  }
  const [sealed, turning, front, tilted, final] = [0, 1, 2, 3, 4].map(silhouette);
  const area = (mask) => mask.filter(Boolean).length;
  assert.equal(area(sealed), 0);
  assert.ok(area(turning) > 500 && area(turning) < area(front) * 0.75);
  assert.ok(area(final) > 3000);
  assert.ok(front.filter((pixel, i) => pixel !== tilted[i]).length > 160);
});

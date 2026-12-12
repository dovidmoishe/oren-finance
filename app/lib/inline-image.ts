import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { fetchRemoteImage } from "@/lib/wrapped-fetch";

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/svg+xml", "image/webp", "image/avif"]);
/** Types Satori can't draw: most Jupiter token icons are WebP. They're turned into PNG first. */
const CONVERT_TYPES = new Set(["image/webp", "image/avif"]);

/**
 * Inlines a logo or avatar for Satori, from our own public folder or over https, so a slow
 * host can't break the render. Remote reads go through `fetchRemoteImage`: public hosts
 * only, checked redirects, at most 600 KB within 3 seconds. Undefined when nothing works,
 * and the art draws its fallback.
 */
export async function inlineImage(src: string | undefined): Promise<string | undefined> {
  if (!src) return undefined;
  try {
    if (src.startsWith("/") && !src.includes("..")) {
      const type = src.endsWith(".png") ? "image/png" : src.endsWith(".svg") ? "image/svg+xml" : /\.jpe?g$/.test(src) ? "image/jpeg" : "";
      if (!type) return undefined;
      return `data:${type};base64,${await readFile(join(process.cwd(), "public", src), "base64")}`;
    }
    const image = await fetchRemoteImage(src, IMAGE_TYPES);
    if (!image) return undefined;
    if (CONVERT_TYPES.has(image.type)) {
      // Logos are drawn at most 620 px wide; bigger is wasted work for the renderer.
      const png = await sharp(image.bytes, { limitInputPixels: 4096 * 4096 }).resize(640, 640, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
      return `data:image/png;base64,${png.toString("base64")}`;
    }
    return `data:${image.type};base64,${image.bytes.toString("base64")}`;
  } catch {
    // Documented fallback: an image that can't be had is drawn as the art's placeholder.
    return undefined;
  }
}

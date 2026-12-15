import { fetchRemoteImage } from "@/lib/wrapped-fetch";
import { allowLogo, visitorOf } from "@/lib/wrapped-limit";

/** Raster only: an SVG served from Oren's own origin could carry script. */
const TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

/**
 * Serves a token logo through Oren, so viewers' browsers never contact a host picked by
 * whoever minted the token. Same limits as the image renderer: https, no redirects, no
 * private hosts, an image type, 600 KB at most.
 */
export async function GET(request: Request) {
  const src = new URL(request.url).searchParams.get("u");
  if (!src || src.length > 2_048) return new Response("Missing logo", { status: 400 });
  if (!allowLogo(visitorOf(request))) return new Response("Slow down", { status: 429, headers: { "Retry-After": "60" } });
  const image = await fetchRemoteImage(src, TYPES);
  if (!image) return new Response("Logo unavailable", { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
  return new Response(new Uint8Array(image.bytes), {
    headers: {
      "Content-Type": image.type,
      "Cache-Control": "public, max-age=86400, s-maxage=86400",
      "Content-Security-Policy": "default-src 'none'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

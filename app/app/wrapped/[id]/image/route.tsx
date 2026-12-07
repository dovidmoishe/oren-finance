import { renderWrappedImage } from "@/lib/wrapped-art";
import { fetchWrapped } from "@/lib/wrapped-server";
import { allowPreview, visitorOf } from "@/lib/wrapped-limit";

/** The link preview (1200 × 630). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Any query string would miss the CDN's copy and render again; send it to the bare URL.
  const url = new URL(request.url);
  if (url.search) return Response.redirect(new URL(url.pathname, url), 308);
  if (!allowPreview(visitorOf(request))) return new Response("Slow down", { status: 429, headers: { "Retry-After": "60" } });
  const wrapped = await fetchWrapped(id);
  if (wrapped === null) return new Response("Wrapped not found", { status: 404 });
  if (!wrapped) return new Response("Wrapped unavailable", { status: 503, headers: { "Retry-After": "30" } });
  return renderWrappedImage(wrapped);
}

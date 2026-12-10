import { renderCardImage } from "@/lib/x-card-art";
import { cardImagePath } from "@/lib/x-card";
import { fetchCard } from "@/lib/x-card-server";

/** The share image: the 1200 × 630 link preview, or the 1080 × 1350 card with `?download=1`. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Only the bare URL and `?download=1` are served, so a junk query string can't miss the CDN's copy.
  const url = new URL(request.url);
  const download = url.searchParams.get("download") === "1";
  const canonical = download ? "?download=1" : "";
  if (url.search !== canonical) return Response.redirect(new URL(`${url.pathname}${canonical}`, url), 308);
  const card = await fetchCard(id);
  if (card === null) return new Response("Card not found", { status: 404 });
  if (!card) return new Response("Card unavailable", { status: 503, headers: { "Retry-After": "5", "Cache-Control": "no-store" } });
  // A remade card's old link shows the current one.
  if (card.id !== id) return Response.redirect(new URL(`${cardImagePath(card.id, download)}`, url), 307);
  return renderCardImage(card, download ? "portrait" : "landscape");
}

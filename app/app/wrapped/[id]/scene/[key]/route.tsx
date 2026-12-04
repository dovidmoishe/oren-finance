import { PRIVATE_SCENES, isSceneKey } from "@/lib/wrapped";
import { renderWrappedScene } from "@/lib/wrapped-art";
import { allowRender, visitorOf } from "@/lib/wrapped-limit";
import { fetchOwnerWrapped, fetchWrapped } from "@/lib/wrapped-server";

/**
 * One scene of a Wrapped as a 1080 × 1920 image.
 * Private scenes (profit, amounts) render for the signed-in owner only, and never cache.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string; key: string }> }) {
  const { id, key } = await params;
  if (!isSceneKey(key)) return new Response("Scene not found", { status: 404 });
  const url = new URL(request.url);
  const asked = url.searchParams.get("kind");
  // Only `?kind=stocks|crypto` means anything. Anything else would miss the CDN's copy and
  // render again, so it goes to the canonical URL instead.
  const canonical = asked === "stocks" || asked === "crypto" ? `?kind=${asked}` : "";
  if (url.search !== canonical) return Response.redirect(new URL(`${url.pathname}${canonical}`, url), 308);
  if (!allowRender(visitorOf(request))) return new Response("Slow down", { status: 429, headers: { "Retry-After": "60" } });

  const kind = asked === "crypto" ? "crypto" : "stocks";
  const authorization = request.headers.get("authorization");
  let wrapped = await fetchWrapped(id);
  let owner = false;
  // Just switched between stocks and crypto: the cached copy may still be the other one.
  // Only the signed-in owner can have switched, so only their request skips the cache.
  if (wrapped && asked && wrapped.stats.kind !== kind && authorization) wrapped = await fetchWrapped(id, { fresh: true });
  const needsOwner = !!wrapped && ((asked && wrapped.stats.kind !== kind) || (PRIVATE_SCENES.includes(key) && !wrapped.amounts));
  if (wrapped && needsOwner) {
    // The other kind, or figures that aren't public: only the signed-in owner gets them.
    if (!authorization) return new Response("Scene not found", { status: 404 });
    const mine = await fetchOwnerWrapped(id, authorization, asked ? kind : wrapped.stats.kind);
    if (mine === "unavailable") return new Response("Wrapped unavailable", { status: 503, headers: { "Retry-After": "10" } });
    if (mine === "missing") return new Response("Not your Wrapped", { status: 404 });
    wrapped = { ...wrapped, ...mine };
    owner = true;
  }
  if (wrapped === null) return new Response("Wrapped not found", { status: 404 });
  if (!wrapped) return new Response("Wrapped unavailable", { status: 503, headers: { "Retry-After": "30" } });
  const image = await renderWrappedScene(wrapped, key, { private: owner });
  return image ?? new Response("Scene not found", { status: 404 });
}

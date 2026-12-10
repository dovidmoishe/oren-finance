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

  const kind = asked === "crypto" ? "crypto" : asked === "stocks" ? "stocks" : undefined;
  const authorization = request.headers.get("authorization");
  // Lookup cards publish either kind they have. An owner card's other kind, and
  // any scene with dollar figures, still requires that card's signed-in owner.
  let wrapped = await fetchWrapped(id, kind ? { kind } : {});
  if (wrapped === undefined) return new Response("Wrapped unavailable", { status: 503, headers: { "Retry-After": "30" } });
  let owner = false;
  const publicKind = wrapped != null && (!kind || wrapped.stats.kind === kind);
  const privateScene = wrapped != null && publicKind && PRIVATE_SCENES.includes(key) && !wrapped.amounts;
  if (!publicKind || privateScene) {
    if (!authorization) return new Response(wrapped === null && !kind ? "Wrapped not found" : "Scene not found", { status: 404 });
    const shell = wrapped ?? (await fetchWrapped(id, { fresh: true }));
    if (shell === undefined) return new Response("Wrapped unavailable", { status: 503, headers: { "Retry-After": "30" } });
    if (!shell) return new Response("Wrapped not found", { status: 404 });
    const mine = await fetchOwnerWrapped(id, authorization, kind ?? shell.stats.kind);
    if (mine === "unavailable") return new Response("Wrapped unavailable", { status: 503, headers: { "Retry-After": "10" } });
    if (mine === "missing") return new Response("Not your Wrapped", { status: 404 });
    wrapped = { ...shell, ...mine };
    owner = true;
  }
  if (wrapped === null) return new Response("Wrapped not found", { status: 404 });
  if (!wrapped) return new Response("Wrapped unavailable", { status: 503, headers: { "Retry-After": "30" } });
  const image = await renderWrappedScene(wrapped, key, { private: owner });
  return image ?? new Response("Scene not found", { status: 404 });
}

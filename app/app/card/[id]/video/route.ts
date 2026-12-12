import { RenderBusyError, renderQueue } from "@/lib/render-queue";
import { VisitorLimitError, visitorQuota } from "@/lib/visitor-quota";
import { visitorOf } from "@/lib/wrapped-limit";
import { renderCardFace, renderVideoOverlays } from "@/lib/x-card-art";
import { cardVideoPath } from "@/lib/x-card";
import { fetchCard } from "@/lib/x-card-server";
import { encodeCardVideo } from "@/lib/x-card-video";
import type { XCard } from "@/types/x-card";

const pending = new Map<string, Promise<Buffer>>();
const recent = new Map<string, Buffer>();

/**
 * Each app replica has bounded CPU and memory: two encodes run at once and a few more wait
 * their turn; past that the client is told to come back shortly. Concurrent taps for the
 * same card share one encode.
 */
const encodes = renderQueue({ slots: 2, waiting: 8 });

/** Fresh encodes each visitor may start in ten minutes; videos already made or under way are free. */
const admit = visitorQuota({ limit: 4, windowMs: 10 * 60_000 });

function videoFor(card: XCard, visitor: string) {
  const key = JSON.stringify(card);
  const hit = recent.get(key);
  if (hit) {
    recent.delete(key);
    recent.set(key, hit);
    return Promise.resolve(hit);
  }
  const shared = pending.get(key);
  if (shared) return shared;
  const admission = admit(visitor);
  if (!admission.ok) return Promise.reject(new VisitorLimitError(admission.retryAfter));
  const job = encodes(async () => {
    const [face, overlays] = await Promise.all([renderCardFace(card), renderVideoOverlays(card)]);
    const mp4 = await encodeCardVideo(face, overlays);
    if (recent.size >= 12) recent.delete(recent.keys().next().value!);
    recent.set(key, mp4);
    return mp4;
  })
    .catch((error: unknown) => {
      // A refused encode (full queue) does not count against the visitor.
      if (error instanceof RenderBusyError) admission.refund();
      throw error;
    })
    .finally(() => pending.delete(key));
  pending.set(key, job);
  return job;
}

/**
 * Same lifetime as the share image: a shared cache can serve a video for a few minutes, so
 * repeat downloads skip the encoder, and a deleted card stops being served soon after.
 */
const SHARED_CACHE = "public, max-age=60, s-maxage=300, stale-while-revalidate=60";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const card = await fetchCard(id);
  if (card === null) return new Response("Card not found", { status: 404 });
  const unavailable = () => new Response("Video temporarily unavailable", { status: 503, headers: { "Retry-After": "5", "Cache-Control": "no-store" } });
  if (!card) return unavailable();
  // A remade card's old link plays the current one.
  if (card.id !== id) return Response.redirect(new URL(cardVideoPath(card.id), request.url), 307);
  try {
    const video = await videoFor(card, visitorOf(request));
    return new Response(new Uint8Array(video), {
      headers: {
        "Content-Type": "video/mp4",
        "Content-Disposition": `attachment; filename="oren-card-${card.username.replace(/[^\w]/g, "") || id}.mp4"`,
        "Cache-Control": SHARED_CACHE,
      },
    });
  } catch (error) {
    if (error instanceof VisitorLimitError) {
      return new Response("Too many new videos, try again later", { status: 429, headers: { "Retry-After": String(error.retryAfter), "Cache-Control": "no-store" } });
    }
    if (error instanceof RenderBusyError) return unavailable();
    console.error("Card video render failed", error instanceof Error ? error.name + ": " + error.message : "unknown error");
    return unavailable();
  }
}

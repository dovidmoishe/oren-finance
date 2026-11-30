import { renderCardImage, renderVideoOverlays } from "@/lib/x-card-art";
import { fetchCard } from "@/lib/x-card-server";
import { encodeCardVideo } from "@/lib/x-card-video";
import type { XCard } from "@/types/x-card";

const pending = new Map<string, Promise<Buffer>>();
const recent = new Map<string, Buffer>();

// Each app replica has bounded CPU and memory. Concurrent taps for the same card share one encode.
function videoFor(card: XCard) {
  const key = JSON.stringify(card);
  const cached = recent.get(key) ?? pending.get(key);
  if (cached) return cached;
  if (pending.size >= 2) return null;
  const job = (async () => {
    const [face, overlays] = await Promise.all([renderCardImage(card, "face").then((image) => image.arrayBuffer()), renderVideoOverlays(card)]);
    const mp4 = await encodeCardVideo(face, overlays);
    if (recent.size >= 12) recent.delete(recent.keys().next().value!);
    recent.set(key, mp4);
    return mp4;
  })().finally(() => pending.delete(key));
  pending.set(key, job);
  return job;
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const card = await fetchCard(id);
  if (card === null) return new Response("Card not found", { status: 404 });
  const unavailable = () => new Response("Video temporarily unavailable", { status: 503, headers: { "Retry-After": "5", "Cache-Control": "no-store" } });
  if (!card) return unavailable();
  try {
    const video = await videoFor(card);
    if (!video) return unavailable();
    return new Response(new Uint8Array(video), {
      headers: {
        "Content-Type": "video/mp4",
        "Content-Disposition": `attachment; filename="oren-card-${card.username.replace(/[^\w]/g, "") || id}.mp4"`,
        "Cache-Control": "private, max-age=60",
      },
    });
  } catch (error) {
    console.error("Card video render failed", error instanceof Error ? error.name + ": " + error.message : "unknown error");
    return unavailable();
  }
}

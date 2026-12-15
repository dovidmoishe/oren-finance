import { renderWrappedFrames } from "@/lib/wrapped-art";
import { visitorOf } from "@/lib/wrapped-limit";
import { fetchWrapped } from "@/lib/wrapped-server";
import { encodeWrappedVideo } from "@/lib/wrapped-video";
import type { Wrapped } from "@/types/wrapped";

const pending = new Map<string, Promise<Buffer>>();
const recent = new Map<string, Buffer>();
/** Finished videos kept per replica, by total size; the oldest go first. */
const RECENT_BYTES = 48 * 1024 * 1024;
let recentBytes = 0;

function remember(key: string, mp4: Buffer) {
  if (mp4.byteLength > RECENT_BYTES) return;
  while (recentBytes + mp4.byteLength > RECENT_BYTES && recent.size) {
    const [oldest, buffer] = recent.entries().next().value!;
    recent.delete(oldest);
    recentBytes -= buffer.byteLength;
  }
  recent.set(key, mp4);
  recentBytes += mp4.byteLength;
}

/** Fresh encodes each visitor may start in ten minutes; videos already made are free. */
const ENCODES_PER_VISITOR = 4;
const WINDOW_MS = 10 * 60_000;
const encodes = new Map<string, number[]>();

function allowEncode(visitor: string, now = Date.now()) {
  const recentStarts = (encodes.get(visitor) ?? []).filter((at) => now - at < WINDOW_MS);
  if (recentStarts.length >= ENCODES_PER_VISITOR) return false;
  recentStarts.push(now);
  encodes.set(visitor, recentStarts);
  // Keep the map small: forget visitors who have gone quiet.
  if (encodes.size > 5_000) for (const [key, starts] of encodes) if (starts.every((at) => now - at >= WINDOW_MS)) encodes.delete(key);
  return true;
}

// Each app replica has bounded CPU and memory. Concurrent taps for the same Wrapped share one encode.
function videoFor(wrapped: Wrapped, visitor: string) {
  const key = JSON.stringify(wrapped);
  const cached = recent.get(key) ?? pending.get(key);
  if (cached) return cached;
  if (pending.size >= 2 || !allowEncode(visitor)) return null;
  const job = (async () => {
    const mp4 = await encodeWrappedVideo(await renderWrappedFrames(wrapped));
    remember(key, mp4);
    return mp4;
  })().finally(() => pending.delete(key));
  pending.set(key, job);
  return job;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const wrapped = await fetchWrapped(id);
  if (wrapped === null) return new Response("Wrapped not found", { status: 404 });
  const unavailable = () => new Response("Video temporarily unavailable", { status: 503, headers: { "Retry-After": "5", "Cache-Control": "no-store" } });
  if (!wrapped) return unavailable();
  try {
    const video = await videoFor(wrapped, visitorOf(request));
    if (!video) return unavailable();
    return new Response(new Uint8Array(video), {
      headers: {
        "Content-Type": "video/mp4",
        "Content-Disposition": `attachment; filename="oren-wrapped-${wrapped.stats.year}.mp4"`,
        "Cache-Control": "private, max-age=60",
      },
    });
  } catch (error) {
    console.error("Wrapped video render failed", error instanceof Error ? error.name + ": " + error.message : "unknown error");
    return unavailable();
  }
}

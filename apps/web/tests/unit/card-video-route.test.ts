import { beforeEach, describe, expect, it, vi } from "vitest";

const encodeCardVideo = vi.hoisted(() => vi.fn(async () => Buffer.from("mp4")));
vi.mock("@/lib/x-card-video", () => ({ encodeCardVideo }));
vi.mock("@/lib/x-card-art", () => ({ renderCardFace: async () => new ArrayBuffer(1), renderVideoOverlays: async () => undefined }));
vi.mock("@/lib/x-card-server", () => ({
  fetchCard: async (id: string) => ({ id, number: 1, username: "dave", name: "Dave", picks: [], source: "posts", postsRead: 1, createdAt: "2026-12-01" }),
}));

type Route = typeof import("@/app/card/[id]/video/route");
let GET: Route["GET"];
let RenderBusyError: typeof import("@/lib/render-queue").RenderBusyError;

const ids = Array.from({ length: 8 }, (_, i) => `card${String(i).padStart(8, "0")}`);
const get = (id: string, visitor = "203.0.113.9") =>
  GET(new Request(`https://oren.finance/card/${id}/video`, { headers: { "x-forwarded-for": visitor } }), { params: Promise.resolve({ id }) });

describe("the card video route", () => {
  beforeEach(async () => {
    // A fresh module per test: the limit and the cache are module state.
    vi.resetModules();
    encodeCardVideo.mockClear();
    ({ GET } = await import("@/app/card/[id]/video/route"));
    // The route's own copy, so `instanceof` holds after the module reset.
    ({ RenderBusyError } = await import("@/lib/render-queue"));
  });

  it("serves a finished video from shared caches for a few minutes", async () => {
    const response = await get(ids[0]);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=60, s-maxage=300, stale-while-revalidate=60");
    expect(response.headers.get("content-type")).toBe("video/mp4");
  });

  it("limits fresh encodes per visitor but serves videos already made for free", async () => {
    for (const id of ids.slice(0, 4)) expect((await get(id)).status).toBe(200);
    const limited = await get(ids[4]);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("cache-control")).toBe("no-store");
    const wait = Number(limited.headers.get("retry-after"));
    expect(wait).toBeGreaterThan(500);
    expect(wait).toBeLessThanOrEqual(600);
    // Cached videos, and other visitors, are unaffected.
    expect((await get(ids[0])).status).toBe(200);
    expect((await get(ids[4], "198.51.100.7")).status).toBe(200);
    expect(encodeCardVideo).toHaveBeenCalledTimes(5);
  });

  it("shares one encode between concurrent requests and charges the visitor once", async () => {
    const responses = await Promise.all(Array.from({ length: 6 }, () => get(ids[0])));
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(encodeCardVideo).toHaveBeenCalledTimes(1);
    for (const id of ids.slice(1, 4)) expect((await get(id)).status).toBe(200);
  });

  it("answers 503 when the encoder is busy without using up the visitor's allowance", async () => {
    encodeCardVideo.mockRejectedValueOnce(new RenderBusyError());
    const busy = await get(ids[0]);
    expect(busy.status).toBe(503);
    expect(busy.headers.get("retry-after")).toBe("5");
    expect(busy.headers.get("cache-control")).toBe("no-store");
    for (const id of ids.slice(0, 4)) expect((await get(id)).status).toBe(200);
  });
});

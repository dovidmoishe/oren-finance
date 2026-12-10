import { afterEach, describe, expect, it, vi } from "vitest";
import { renderLimitMinutes, renderRetry } from "@/hooks/queries/x-card";
import { CardRenderBusyError, createXCard, getMyXCard, loadCardImage, loadCardVideo } from "@/services/x-card-service";

const card = { id: "abcdefghijkl", username: "dave" };

describe("card renders when the server is busy", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("turns a 503 into a busy error that waits as long as the server asked", async () => {
    vi.stubGlobal("fetch", async () => new Response("Busy", { status: 503, headers: { "Retry-After": "7" } }));
    const error = await loadCardImage(card).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CardRenderBusyError);
    expect((error as CardRenderBusyError).retryAfterMs).toBe(7000);
  });

  it("caps a long Retry-After and treats other failures as plain errors", async () => {
    vi.stubGlobal("fetch", async () => new Response("Busy", { status: 503, headers: { "Retry-After": "600" } }));
    expect(((await loadCardVideo(card).catch((caught: unknown) => caught)) as CardRenderBusyError).retryAfterMs).toBe(30_000);
    vi.stubGlobal("fetch", async () => new Response("Nope", { status: 404 }));
    const error = await loadCardVideo(card).catch((caught: unknown) => caught);
    expect(error).not.toBeInstanceOf(CardRenderBusyError);
  });

  it("keeps a visitor limit's full wait so the client stops instead of retrying into it", async () => {
    vi.stubGlobal("fetch", async () => new Response("Limited", { status: 429, headers: { "Retry-After": "420" } }));
    const limited = (await loadCardVideo(card).catch((caught: unknown) => caught)) as CardRenderBusyError;
    expect(limited).toBeInstanceOf(CardRenderBusyError);
    expect(limited.limited).toBe(true);
    expect(limited.retryAfterMs).toBe(420_000);
    expect(renderRetry.retry(0, limited)).toBe(false);
    expect(renderRetry.retry(0, new CardRenderBusyError(20_000, true))).toBe(true);
  });

  it("backs off a busy renderer a few times, never sooner than it asked", () => {
    const busy = new CardRenderBusyError(5000);
    expect([0, 1, 2, 3, 4, 5].map((failures) => renderRetry.retry(failures, busy))).toEqual([true, true, true, true, true, false]);
    const delays = [0, 1, 2, 3].map((failures) => renderRetry.retryDelay(failures, busy));
    expect(delays.map((delay) => Math.floor(delay / 1000) * 1000)).toEqual([5000, 10_000, 20_000, 30_000]);
    expect(renderRetry.retryDelay(0, new CardRenderBusyError(25_000))).toBeGreaterThanOrEqual(25_000);
    expect(renderRetry.retry(2, new Error("boom"))).toBe(false);
  });
});

describe("a render limit's wait", () => {
  it("is told in whole minutes, only for the visitor limit", () => {
    expect(renderLimitMinutes(new CardRenderBusyError(10 * 60_000 + 1, true))).toBe(11);
    expect(renderLimitMinutes(new CardRenderBusyError(5_000, true))).toBe(1);
    expect(renderLimitMinutes(new CardRenderBusyError(30_000))).toBeUndefined();
    expect(renderLimitMinutes(new Error("Card video unavailable"))).toBeUndefined();
  });
});

describe("authenticated card requests", () => {
  afterEach(() => vi.unstubAllGlobals());
  const token = async () => "token";
  const json = (body: unknown) => async () => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });

  it("parses the account's card at the service boundary", async () => {
    vi.stubGlobal("fetch", json({ xLinked: true, card: { id: "abcdefghijkl", number: 1, username: "dave", name: "Dave", picks: [], source: "posts", postsRead: 3, createdAt: "2026-12-01", secret: "x" } }));
    const mine = await getMyXCard(token);
    expect(mine.card && "secret" in mine.card).toBe(false);
    vi.stubGlobal("fetch", json({ xLinked: "yes" }));
    await expect(getMyXCard(token)).rejects.toThrow("Unexpected card response");
  });

  it("refuses a create response it doesn't recognise", async () => {
    vi.stubGlobal("fetch", json({ status: "no_match" }));
    expect(await createXCard(token)).toEqual({ status: "no_match" });
    vi.stubGlobal("fetch", json({ status: "ready", card: { id: "bad" } }));
    await expect(createXCard(token)).rejects.toThrow("Unexpected card response");
  });
});

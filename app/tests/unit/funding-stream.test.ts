import { afterEach, describe, expect, it, vi } from "vitest";
import { FundingStreamError, parseFundingChunk, streamFunding } from "@/services/funding-stream";

const snapshot = { wallet: "wallet", network: "mainnet", commitment: "confirmed", usdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", solLamports: "100", usdcAtomic: "1234567", sol: "0.0000001", usdc: "1.234567", slot: 100, updatedAt: "2026-10-27T12:00:00.000Z" };
const sse = (body: unknown) => new Response(`data: ${JSON.stringify(body)}\n\n`, { headers: { "Content-Type": "text/event-stream" } });
const fetchMock = vi.fn<typeof fetch>();

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

function stubFetch() {
  vi.stubGlobal("fetch", fetchMock);
}

const notRetryable = (error: unknown) => error instanceof FundingStreamError && error.retryable === false;

describe("funding stream parser", () => {
  it("survives every chunk boundary, ignores heartbeats and flushes at EOF", () => {
    const event = { type: "snapshot", data: snapshot };
    const frame = `: heartbeat\r\n\r\ndata: ${JSON.stringify(event)}\r\n\r\n`;
    for (let split = 0; split <= frame.length; split++) {
      const first = parseFundingChunk("", frame.slice(0, split));
      const second = parseFundingChunk(first.buffer, frame.slice(split), true);
      expect([...first.events, ...second.events]).toEqual([event]);
      expect(second.buffer).toBe("");
    }
  });

  it.each([{ network: "devnet" }, { commitment: "processed" }, { usdcAtomic: "1.25" }, { solLamports: "-1" }, { slot: NaN }])(
    "rejects an invalid snapshot %o",
    (change) => {
      expect(() => parseFundingChunk("", `data: ${JSON.stringify({ type: "snapshot", data: { ...snapshot, ...change } })}\n\n`)).toThrow();
    },
  );
});

describe("streamFunding", () => {
  it("keeps the session token in headers, never in the URL", async () => {
    stubFetch();
    fetchMock.mockResolvedValue(sse({ type: "snapshot", data: snapshot }));
    const events: unknown[] = [];
    await streamFunding("wallet", async () => "private-token", (event) => events.push(event), new AbortController().signal);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/portfolio\/wallet\/funding\/stream$/);
    expect(String(url)).not.toContain("private-token");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer private-token");
    expect(events).toHaveLength(1);
  });

  it("fails closed without a login or with balances for another wallet", async () => {
    stubFetch();
    fetchMock.mockImplementation(async () => sse({ type: "snapshot", data: { ...snapshot, wallet: "other" } }));
    const signal = new AbortController().signal;
    await expect(streamFunding("wallet", async () => null, () => {}, signal)).rejects.toSatisfy(notRetryable);
    expect(fetchMock).not.toHaveBeenCalled();
    const onEvent = vi.fn();
    await expect(streamFunding("wallet", async () => "token", onEvent, signal)).rejects.toSatisfy(notRetryable);
    expect(onEvent).not.toHaveBeenCalled();
  });

  it.each([401, 403, 503])("stops automatic retries on a %i response", async (status) => {
    stubFetch();
    fetchMock.mockResolvedValue(new Response("", { status }));
    await expect(streamFunding("wallet", async () => "token", () => {}, new AbortController().signal)).rejects.toSatisfy(notRetryable);
  });

  it("cannot open a stream after sign-out while a token refresh is pending", async () => {
    stubFetch();
    let finish!: (token: string) => void;
    const token = new Promise<string>((resolve) => { finish = resolve; });
    const controller = new AbortController();
    const pending = streamFunding("wallet", () => token, () => {}, controller.signal);
    controller.abort();
    finish("token");
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

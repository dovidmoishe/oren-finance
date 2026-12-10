import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/services/api-client";
import { parseWrappedAddress, readWrappedByAddress, startWrappedByAddress } from "@/services/wrapped-service";

const fetchMock = vi.fn<typeof fetch>();

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

function stats(extra: Record<string, unknown> = {}) {
  return {
    kind: "stocks",
    year: 2026,
    trades: 2,
    buys: 2,
    sells: 0,
    stocks: 1,
    activeDays: 1,
    topStocks: [{ assetId: "aapl", ticker: "AAPL", name: "Apple", trades: 2 }],
    weekendShare: 0,
    nightShare: 0,
    holdings: [],
    persona: "explorer",
    medianHoldDays: null,
    roundTrips: 0,
    partial: false,
    personaTitle: "Quiet stacker",
    ...extra,
  };
}

function ready(extraStats: Record<string, unknown> = {}) {
  return {
    status: "ready",
    token: "abcdefghijkl",
    wrapped: {
      walletShort: "abcd…wxyz",
      stats: stats(extraStats),
      createdAt: "2026-12-01T00:00:00.000Z",
      shareId: "abcdefghijkl",
      number: 7,
    },
    choices: { stocks: { trades: 2, assets: 1 }, crypto: null },
  };
}

describe("wrapped address responses", () => {
  it("parses each status and keeps fields the card renders", () => {
    const building = { status: "building", token: "abcdefghijkl", scanned: 3, total: null };
    expect(parseWrappedAddress(building)).toEqual(building);
    expect(parseWrappedAddress({ status: "empty", token: "abcdefghijkl", year: 2026 })).toEqual({ status: "empty", token: "abcdefghijkl", year: 2026 });
    expect(parseWrappedAddress({ status: "failed", token: "abcdefghijkl" })).toEqual({ status: "failed", token: "abcdefghijkl" });
    const card = ready({ note: "kept" });
    const parsed = parseWrappedAddress(card);
    if (parsed.status !== "ready") throw new Error("expected ready");
    expect(parsed.wrapped.stats.personaTitle).toBe("Quiet stacker");
    expect(parsed.wrapped.stats).toMatchObject({ note: "kept" });
    expect(parsed.wrapped.shareId).toBe("abcdefghijkl");
    expect(parsed.choices.crypto).toBeNull();
  });

  it("rejects a malformed payload without echoing it", () => {
    const secret = "SECRET_WALLET_VALUE";
    const bad = [
      null,
      [],
      { status: "building", token: "abcdefghijkl", scanned: "3", total: null },
      { status: "ready", token: "abcdefghijkl", note: secret },
      { status: "nope", token: "abcdefghijkl" },
      { status: "empty", token: "abcdefghijkl" },
      { status: "failed" },
      { ...ready(), wrapped: { ...ready().wrapped, stats: { ...stats(), trades: "many" } } },
    ];
    for (const payload of bad) {
      expect(() => parseWrappedAddress(payload)).toThrowError(/^Wrapped response was not valid\.$/);
      try {
        parseWrappedAddress(payload);
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).not.toContain(secret);
      }
    }
  });

  it("parses a live lookup and leaves an HTTP error as the request error", async () => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValueOnce(Response.json(ready()));
    const parsed = await startWrappedByAddress("wallet");
    expect(parsed.status).toBe("ready");

    fetchMock.mockResolvedValueOnce(Response.json({ status: "building", token: "abcdefghijkl", scanned: 1, total: 4 }));
    await expect(readWrappedByAddress("abcdefghijkl", "crypto")).resolves.toMatchObject({ status: "building", scanned: 1 });
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("kind=crypto");

    fetchMock.mockResolvedValueOnce(Response.json({ status: "broken" }));
    await expect(startWrappedByAddress("wallet")).rejects.toThrow("Wrapped response was not valid.");

    fetchMock.mockResolvedValueOnce(Response.json({ message: "Enter a Solana address." }, { status: 400 }));
    await expect(startWrappedByAddress("bad")).rejects.toBeInstanceOf(ApiError);
  });
});

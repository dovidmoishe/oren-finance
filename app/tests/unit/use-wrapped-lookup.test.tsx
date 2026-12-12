// @vitest-environment jsdom
import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/services/api-client";
import { FAILURE_COPY, useWrappedLookup, WRAPPED_POLL_BASE_MS, WRAPPED_POLL_CAP_MS, WRAPPED_POLL_MISSES, type Ready } from "@/hooks/use-wrapped-lookup";
import { renderHookWithProviders } from "./support/render";

const startWrappedByAddress = vi.hoisted(() => vi.fn());
const readWrappedByAddress = vi.hoisted(() => vi.fn());
vi.mock("@/services/wrapped-service", () => ({ startWrappedByAddress, readWrappedByAddress }));

const TOKEN = "abcdefghijkl";
const LIMIT = "You've looked up enough wallets for now. You can open one you've already viewed, and another opens up as time passes.";

function building(scanned = 0, total: number | null = null) {
  return { status: "building", token: TOKEN, scanned, total };
}

function ready(kind: "stocks" | "crypto") {
  return {
    status: "ready",
    token: TOKEN,
    wrapped: {
      walletShort: "abcd…wxyz",
      stats: { kind, year: 2026 },
      createdAt: "2026-12-01T00:00:00.000Z",
      shareId: TOKEN,
      number: 7,
    },
    choices: { stocks: { trades: 2, assets: 1 }, crypto: { trades: 4, assets: 2 } },
  };
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
    // Query notifications are scheduled with setTimeout(0) after the read settles.
    await vi.advanceTimersByTimeAsync(0);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  startWrappedByAddress.mockReset();
  readWrappedByAddress.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useWrappedLookup", () => {
  it("waits out the same backoff, resets it after a good read, and stops when the year is ready", async () => {
    startWrappedByAddress.mockResolvedValue(building());
    readWrappedByAddress
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(building(2, 8))
      .mockResolvedValueOnce(ready("stocks"));
    const { result } = renderHookWithProviders(() => useWrappedLookup());
    await act(async () => {
      await result.current.lookup("wallet");
    });
    expect(result.current.phase).toMatchObject({ kind: "building", token: TOKEN, scanned: 0 });
    expect(readWrappedByAddress).not.toHaveBeenCalled();

    await advance(WRAPPED_POLL_BASE_MS - 1);
    expect(readWrappedByAddress).not.toHaveBeenCalled();
    await advance(1);
    expect(readWrappedByAddress).toHaveBeenCalledTimes(1);
    expect(readWrappedByAddress).toHaveBeenCalledWith(TOKEN, undefined, expect.any(AbortSignal));

    // The miss stretches the next wait from 2s to 4s.
    await advance(WRAPPED_POLL_BASE_MS);
    expect(readWrappedByAddress).toHaveBeenCalledTimes(1);
    await advance(WRAPPED_POLL_BASE_MS);
    expect(readWrappedByAddress).toHaveBeenCalledTimes(2);
    expect(result.current.phase).toMatchObject({ kind: "building", scanned: 2, total: 8 });

    // A good read puts the wait back to 2s, then a ready card stops it.
    await advance(WRAPPED_POLL_BASE_MS - 1);
    expect(readWrappedByAddress).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(readWrappedByAddress).toHaveBeenCalledTimes(3);
    expect(result.current.phase.kind).toBe("ready");
    await advance(WRAPPED_POLL_CAP_MS);
    expect(readWrappedByAddress).toHaveBeenCalledTimes(3);
  });

  it("stops after six slow errors and on the first limit", async () => {
    startWrappedByAddress.mockResolvedValue(building());
    readWrappedByAddress.mockRejectedValue(new Error("down"));
    const slow = renderHookWithProviders(() => useWrappedLookup());
    await act(async () => {
      await slow.result.current.lookup("wallet");
    });
    for (let miss = 0; miss < WRAPPED_POLL_MISSES; miss += 1) {
      await advance(Math.min(WRAPPED_POLL_BASE_MS * 2 ** miss, WRAPPED_POLL_CAP_MS));
    }
    expect(readWrappedByAddress).toHaveBeenCalledTimes(WRAPPED_POLL_MISSES);
    expect(slow.result.current.phase).toMatchObject({ kind: "failed", reason: "slow", message: FAILURE_COPY.slow });
    await advance(WRAPPED_POLL_CAP_MS);
    expect(readWrappedByAddress).toHaveBeenCalledTimes(WRAPPED_POLL_MISSES);

    readWrappedByAddress.mockReset();
    readWrappedByAddress.mockRejectedValue(new ApiError(LIMIT, 429));
    const limited = renderHookWithProviders(() => useWrappedLookup());
    await act(async () => {
      await limited.result.current.lookup("wallet");
    });
    await advance(WRAPPED_POLL_BASE_MS);
    expect(readWrappedByAddress).toHaveBeenCalledTimes(1);
    expect(limited.result.current.phase).toMatchObject({ kind: "failed", reason: "limit", message: LIMIT });
    await advance(WRAPPED_POLL_CAP_MS);
    expect(readWrappedByAddress).toHaveBeenCalledTimes(1);
  });

  it("shows the usual failure when the lookup body cannot be read", async () => {
    startWrappedByAddress.mockRejectedValue(new Error("Wrapped response was not valid."));
    const { result } = renderHookWithProviders(() => useWrappedLookup());
    await act(async () => {
      await result.current.lookup("wallet");
    });
    expect(result.current.phase).toMatchObject({ kind: "failed", reason: "slow", message: FAILURE_COPY.slow });
    expect(result.current.phase.kind === "failed" && result.current.phase.message).not.toContain("not valid");
  });

  it("switches kind with the same read and leaves the year in place when that read is not ready", async () => {
    startWrappedByAddress.mockResolvedValue(ready("stocks"));
    const { result } = renderHookWithProviders(() => useWrappedLookup());
    await act(async () => {
      await result.current.lookup("wallet");
    });
    if (result.current.phase.kind !== "ready") throw new Error("expected ready");
    const current = result.current.phase;

    readWrappedByAddress.mockResolvedValue(ready("crypto"));
    let next: Ready | undefined;
    await act(async () => {
      next = await result.current.openKind(current, "crypto");
    });
    expect(readWrappedByAddress).toHaveBeenCalledWith(TOKEN, "crypto");
    expect(next?.wrapped.stats.kind).toBe("crypto");
    expect(result.current.phase).toMatchObject({ kind: "ready", token: TOKEN });
    if (result.current.phase.kind !== "ready") throw new Error("expected ready");
    expect(result.current.phase.wrapped.stats.kind).toBe("crypto");

    readWrappedByAddress.mockResolvedValue(building());
    await expect(result.current.openKind(result.current.phase, "stocks")).rejects.toThrow("not ready");
    expect(result.current.phase.kind).toBe("ready");
    if (result.current.phase.kind === "ready") expect(result.current.phase.wrapped.stats.kind).toBe("crypto");
  });
});

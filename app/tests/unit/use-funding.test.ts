// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FundingEvent, FundingSnapshot } from "@/services/funding-stream";

type Stream = { onEvent: (event: FundingEvent) => void; signal: AbortSignal; resolve: () => void };
const streams = vi.hoisted(() => [] as Stream[]);
vi.mock("@/services/funding-stream", () => ({
  FundingStreamError: class FundingStreamError extends Error {},
  streamFunding: (_wallet: string, _token: unknown, onEvent: Stream["onEvent"], signal: AbortSignal) =>
    new Promise<void>((resolve) => { streams.push({ onEvent, signal, resolve }); }),
}));
vi.mock("@/hooks/queries/portfolio", () => ({ refreshWalletPortfolio: vi.fn(async () => {}) }));
vi.mock("@/lib/query/client", () => ({ getQueryClient: () => ({}) }));
vi.mock("@/store", () => ({ useWalletStore: { getState: () => ({ address: "wallet" }) } }));

const { useFunding } = await import("@/hooks/use-funding");

const snapshot: FundingSnapshot = { wallet: "wallet", network: "mainnet", commitment: "confirmed", usdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", solLamports: "100", usdcAtomic: "1234567", sol: "0.0000001", usdc: "1.234567", slot: 100, updatedAt: "2026-10-27T12:00:00.000Z" };
const getToken = async () => "token";
let hidden = false;

function setHidden(value: boolean) {
  hidden = value;
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
}

beforeEach(() => {
  streams.length = 0;
  hidden = false;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("useFunding", () => {
  it("drops the connection while the screen is hidden and reconnects on return without polling", () => {
    const { result, unmount } = renderHook(() => useFunding("wallet", getToken));
    expect(streams).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
    setHidden(true);
    expect(streams[0].signal.aborted).toBe(true);
    expect(result.current.status).toBe("paused");
    setHidden(false);
    expect(streams).toHaveLength(2);
    unmount();
    expect(streams[1].signal.aborted).toBe(true);
    setHidden(false);
    expect(streams).toHaveLength(2);
  });

  it("reconnects a lost stream and ignores stale or post-cleanup balances", async () => {
    const { result, unmount } = renderHook(() => useFunding("wallet", getToken));
    const send = streams[0].onEvent;
    act(() => send({ type: "snapshot", data: snapshot }));
    act(() => send({ type: "snapshot", data: { ...snapshot, slot: 99, usdc: "999" } }));
    expect(result.current.snapshot?.usdc).toBe(snapshot.usdc);

    await act(async () => { streams[0].resolve(); });
    expect(result.current.status).toBe("reconnecting");
    expect(vi.getTimerCount()).toBe(1);
    act(() => { vi.runOnlyPendingTimers(); });
    expect(streams).toHaveLength(2);

    unmount();
    send({ type: "snapshot", data: { ...snapshot, slot: 200, usdc: "999" } });
    expect(result.current.snapshot?.usdc).toBe(snapshot.usdc);
  });
});

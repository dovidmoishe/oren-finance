// @vitest-environment jsdom
import { act, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { queryKeys } from "@/lib/query/keys";
import type { PortfolioRange, PortfolioSnapshot, PortfolioSummary } from "@/types";
import { makeQueryClient } from "@/lib/query/client";
import { renderHookWithProviders } from "./support/render";

/** The app's own defaults (30s freshness, no retries), not the test helper's. */
const app = () => ({ client: makeQueryClient() });

const services = vi.hoisted(() => ({
  getPortfolio: vi.fn(),
  getPortfolioHistory: vi.fn(),
  getPortfolioActivity: vi.fn(),
  getTradingCalendar: vi.fn(),
  getTradingCalendarDay: vi.fn(),
  getVaults: vi.fn(),
}));
vi.mock("@/services/portfolio-service", () => services);
vi.mock("@/services/vault-service", () => ({ getVaults: services.getVaults }));

const { refreshWalletPortfolio, usePortfolioHistoryQuery, usePortfolioQuery, useRefreshPortfolio } = await import("@/hooks/queries/portfolio");
const { useVaultsQuery, useVaultMutations } = await import("@/hooks/queries/vault");
const { usePortfolioStore } = await import("@/store/portfolio-store");

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const point = (value: number, timestamp = "2026-11-18T10:00:00Z"): PortfolioSnapshot =>
  ({ timestamp, totalValueUsd: value }) as PortfolioSnapshot;
const summary = (wallet: string): PortfolioSummary => ({ wallet, positions: [] }) as unknown as PortfolioSummary;

beforeEach(() => {
  for (const mock of Object.values(services)) mock.mockReset();
});

describe("portfolio history", () => {
  it("shows the newest range even when an older range answers last", async () => {
    const week = deferred<PortfolioSnapshot[]>();
    services.getPortfolioHistory.mockImplementation((_wallet: string, range: PortfolioRange) =>
      range === "1W" ? week.promise : Promise.resolve([point(30)]));
    const { result, rerender } = renderHookWithProviders(
      ({ range }: { range: PortfolioRange }) => usePortfolioHistoryQuery("wallet", range),
      { ...app(), initialProps: { range: "1W" as PortfolioRange } },
    );
    rerender({ range: "1M" });
    await waitFor(() => expect(result.current.data).toEqual([point(30)]));
    await act(async () => week.resolve([point(7)]));
    expect(result.current.data).toEqual([point(30)]);
  });

  it("reports a failure and clears it on retry", async () => {
    services.getPortfolioHistory.mockRejectedValueOnce(new Error("offline")).mockResolvedValue([point(1)]);
    const { result } = renderHookWithProviders(() => usePortfolioHistoryQuery("wallet", "1W"), app());
    await waitFor(() => expect(result.current.error?.message).toBe("offline"));
    await act(() => result.current.refetch());
    await waitFor(() => expect(result.current.error).toBeNull());
    expect(result.current.data).toEqual([point(1)]);
  });

  it("reuses a fresh range on return, including an empty one, and an explicit refresh reloads it", async () => {
    services.getPortfolioHistory.mockResolvedValue([]);
    services.getPortfolio.mockResolvedValue(summary("wallet"));
    services.getPortfolioActivity.mockResolvedValue([]);
    const { client } = app();
    const first = renderHookWithProviders(() => usePortfolioHistoryQuery("wallet", "1M"), { client });
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
    first.unmount();
    const again = renderHookWithProviders(() => ({ history: usePortfolioHistoryQuery("wallet", "1M"), refresh: useRefreshPortfolio("wallet") }), { client });
    expect(again.result.current.history.isPending).toBe(false);
    expect(services.getPortfolioHistory).toHaveBeenCalledTimes(1);
    await act(() => again.result.current.refresh());
    expect(services.getPortfolioHistory).toHaveBeenCalledTimes(2);
  });

  it("keeps the chart when a refresh fails", async () => {
    services.getPortfolioHistory.mockResolvedValueOnce([point(12)]).mockRejectedValue(new Error("offline"));
    const { result } = renderHookWithProviders(() => usePortfolioHistoryQuery("wallet", "1W"), app());
    await waitFor(() => expect(result.current.data).toEqual([point(12)]));
    // Reading `error` subscribes this consumer to it, as a component rendering it would.
    expect(result.current.error).toBeNull();
    await act(() => result.current.refetch());
    await waitFor(() => expect(result.current.error?.message).toBe("offline"));
    expect(result.current.data).toEqual([point(12)]);
  });

  it("keeps the selected range as UI state and reset restores the default", () => {
    usePortfolioStore.getState().selectRange("3M");
    expect(usePortfolioStore.getState().selectedRange).toBe("3M");
    usePortfolioStore.getState().reset();
    expect(usePortfolioStore.getState().selectedRange).toBe("1W");
  });
});

describe("wallet-scoped portfolio", () => {
  it("never shows an old wallet's late answer for the next wallet", async () => {
    const old = deferred<PortfolioSummary>();
    services.getPortfolio.mockImplementation((wallet: string) => wallet === "old" ? old.promise : Promise.resolve(summary("new")));
    const { result, rerender } = renderHookWithProviders(({ wallet }: { wallet: string }) => usePortfolioQuery(wallet), { ...app(), initialProps: { wallet: "old" } });
    rerender({ wallet: "new" });
    await waitFor(() => expect(result.current.data?.wallet).toBe("new"));
    await act(async () => old.resolve(summary("old")));
    expect(result.current.data?.wallet).toBe("new");
  });

  it("signing out drops pending reads so a late answer or failure cannot refill the cache", async () => {
    const old = deferred<PortfolioSummary>();
    services.getPortfolio.mockReturnValue(old.promise);
    const { client } = renderHookWithProviders(() => usePortfolioQuery("old"));
    await waitFor(() => expect(services.getPortfolio).toHaveBeenCalled());
    client.removeQueries({ queryKey: queryKeys.wallet.all });
    await act(async () => old.reject(new Error("previous account failed")));
    expect(client.getQueryData(queryKeys.wallet.portfolio("old"))).toBeUndefined();
    expect(client.getQueryState(queryKeys.wallet.portfolio("old"))).toBeUndefined();
  });

  it("coalesces consumers into one read, while a refresh (after a trade or deposit) reloads fresh data", async () => {
    services.getPortfolio.mockResolvedValue(summary("wallet"));
    services.getPortfolioActivity.mockResolvedValue([]);
    services.getPortfolioHistory.mockResolvedValue([]);
    const { result, client } = renderHookWithProviders(() => [usePortfolioQuery("wallet"), usePortfolioQuery("wallet")]);
    await waitFor(() => expect(result.current[1].isSuccess).toBe(true));
    expect(services.getPortfolio).toHaveBeenCalledTimes(1);
    await act(() => refreshWalletPortfolio(client, "wallet"));
    expect(services.getPortfolio).toHaveBeenCalledTimes(2);
  });

  it("does not read without a wallet", () => {
    const { result } = renderHookWithProviders(() => usePortfolioQuery(undefined));
    expect(result.current.fetchStatus).toBe("idle");
    expect(services.getPortfolio).not.toHaveBeenCalled();
  });
});

describe("vaults", () => {
  it("loads the wallet's vaults and a refetch reads again", async () => {
    services.getVaults.mockResolvedValue({ walletAddress: "wallet", totalLockedValueUsd: 0, positions: [], programLive: true });
    const { result } = renderHookWithProviders(() => useVaultsQuery("wallet"));
    await waitFor(() => expect(result.current.data?.programLive).toBe(true));
    await act(() => result.current.refetch());
    expect(services.getVaults).toHaveBeenCalledTimes(2);
  });

  it("refuses to prepare a lock before the program is live", async () => {
    const { result } = renderHookWithProviders(() => useVaultMutations("wallet", false));
    await expect(result.current.prepareLock.mutateAsync({} as never)).rejects.toThrow(/not live/);
  });
});

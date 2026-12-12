// @vitest-environment jsdom
import { act, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useNewsFeed, type NewsScope } from "@/hooks/queries/news";
import { queryKeys } from "@/lib/query/keys";
import type { NewsFeed } from "@/types/news-feed";
import { renderHookWithProviders, testQueryClient } from "./support/render";

const service = vi.hoisted(() => ({ getNewsFeed: vi.fn() }));
vi.mock("@/services/news-feed-service", () => service);

const getAccessToken = async () => "session-token";
const owner = { userId: "owner", wallet: "wallet", getAccessToken };
const feed = (id: string) => ({ items: [{ id }], state: "ready", selection: "latest", generatedAt: "2026-11-21T10:00:00Z", stocks: [], totalHoldings: 0, partial: false }) as unknown as NewsFeed;
const firstId = (value: NewsFeed | undefined) => value?.items[0]?.id;

function mount(scope: NewsScope, identity: { userId?: string; wallet?: string; getAccessToken: () => Promise<string | null> }, client = testQueryClient()) {
  // Spread so every field is tracked: Query re-renders only for fields a render has read.
  return renderHookWithProviders(({ s, i }: { s: NewsScope; i: typeof identity }) => ({ ...useNewsFeed(s, i) }), { client, initialProps: { s: scope, i: identity } });
}

beforeEach(() => {
  service.getNewsFeed.mockImplementation(async (scope: NewsScope, _signal: AbortSignal, auth?: { wallet: string }) => feed(auth ? `${scope}:${auth.wallet}` : scope));
});

describe("useNewsFeed", () => {
  it("reuses each tab's loaded stories across switches and visits", async () => {
    const client = testQueryClient();
    for (const scope of ["for-you", "trending", "for-you", "trending"] as const) {
      const view = mount(scope, owner, client);
      await waitFor(() => expect(view.result.current.isSuccess).toBe(true));
      view.unmount();
    }
    expect(service.getNewsFeed.mock.calls.map(([scope]) => scope)).toEqual(["for-you", "trending"]);
  });

  it("never sends identity with the public trending feed", async () => {
    const view = mount("trending", owner);
    await waitFor(() => expect(view.result.current.isSuccess).toBe(true));
    expect(service.getNewsFeed.mock.calls[0][2]).toBeUndefined();
  });

  it("keeps stories while refreshing, and keeps a failed refresh until an explicit retry", async () => {
    const view = mount("trending", owner);
    await waitFor(() => expect(firstId(view.result.current.data)).toBe("trending"));

    service.getNewsFeed.mockRejectedValueOnce(new Error("offline"));
    await act(() => view.result.current.refetch());
    await waitFor(() => expect(view.result.current.isError).toBe(true));
    expect(firstId(view.result.current.data)).toBe("trending");

    view.unmount();
    const again = mount("trending", owner, view.client);
    expect(again.result.current.isError).toBe(true);
    expect(service.getNewsFeed).toHaveBeenCalledTimes(2);

    service.getNewsFeed.mockResolvedValueOnce(feed("updated"));
    await act(() => again.result.current.refetch());
    await waitFor(() => expect(again.result.current.isError).toBe(false));
    expect(firstId(again.result.current.data)).toBe("updated");
  });

  it("keeps separate personal feeds per account and wallet, and never fetches without both", async () => {
    const client = testQueryClient();
    for (const identity of [owner, { ...owner, userId: "other" }, { ...owner, wallet: "other-wallet" }]) {
      const view = mount("for-you", identity, client);
      await waitFor(() => expect(view.result.current.isSuccess).toBe(true));
      view.unmount();
    }
    expect(service.getNewsFeed).toHaveBeenCalledTimes(3);

    mount("for-you", { ...owner, userId: undefined }, client);
    mount("for-you", { ...owner, wallet: undefined }, client);
    expect(service.getNewsFeed).toHaveBeenCalledTimes(3);
  });

  it("clearing the wallet's data drops private stories but keeps public trending", async () => {
    const client = testQueryClient();
    const personal = mount("for-you", owner, client);
    const trending = mount("trending", owner, client);
    await waitFor(() => expect(personal.result.current.isSuccess && trending.result.current.isSuccess).toBe(true));
    personal.unmount();
    trending.unmount();

    // What signing out or switching wallets does to the cache.
    client.removeQueries({ queryKey: queryKeys.wallet.all });
    expect(client.getQueryData(queryKeys.wallet.newsForYou("wallet", "owner"))).toBeUndefined();
    expect(firstId(client.getQueryData<NewsFeed>(queryKeys.news.trending()))).toBe("trending");
  });
});

// @vitest-environment jsdom
import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NewsFeed } from "@/types/news-feed";
import { renderWithProviders } from "./support/render";

/** The feed query itself is covered in news-feed.test.tsx; this drives the page around it. */
const feedState = vi.hoisted(() => ({
  current: { data: undefined as unknown, isError: false, isFetching: false, isPending: false },
  calls: [] as Array<{ scope: string; identity: { userId?: string; wallet?: string } }>,
  refetch: vi.fn(),
}));
const auth = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const agent = vi.hoisted(() => ({ isSending: false, newChat: vi.fn(), setPanelOpen: vi.fn(), sendMessage: vi.fn() }));

vi.mock("@/hooks/queries/news", () => ({
  useNewsFeed: (scope: string, identity: { userId?: string; wallet?: string }) => {
    feedState.calls.push({ scope, identity });
    return { ...feedState.current, refetch: feedState.refetch };
  },
}));
vi.mock("@/components/auth/auth-context", () => ({ useOrenAuth: () => auth.current }));
vi.mock("@/components/brand/valley-panel", () => ({
  ValleyPanel: ({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) => <section><h2>{title}</h2>{description ? <p>{description}</p> : null}{action}</section>,
}));
vi.mock("@/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store")>()),
  useAgentStore: (select: (state: typeof agent) => unknown) => select(agent),
}));

import { ExplorePage } from "@/components/news/news-page";
import { useExploreStore } from "@/store";

const story = {
  id: "one", headline: "NVIDIA reports quarterly results", summary: "The company published its latest results.", source: "Company newsroom",
  url: "https://example.com/results", publishedAt: "2026-11-19T10:00:00Z", stocks: [{ assetId: "nvda", ticker: "NVDA", name: "NVIDIA" }],
};
const baseFeed = { items: [story], selection: "agent", state: "ready", stocks: story.stocks, totalHoldings: 1, partial: false, generatedAt: "2026-11-19T11:00:00Z" } as unknown as NewsFeed;
const signedIn = { ready: true, authenticated: true, address: "wallet", userId: "owner", getAccessToken: async () => "session" };

function renderPage({ feed = baseFeed as unknown, error = false, scope = "for-you" as "for-you" | "trending", user = signedIn as Record<string, unknown> } = {}) {
  feedState.current = { data: feed, isError: error, isFetching: false, isPending: false };
  auth.current = user;
  act(() => useExploreStore.getState().selectScope(scope));
  return renderWithProviders(<ExplorePage />);
}

beforeEach(() => {
  feedState.calls = [];
  agent.isSending = false;
});

describe("news page", () => {
  it("keeps original source links, dates and factual holdings reasons in the personal feed", () => {
    renderPage();
    expect(screen.getByText(/Selected by Oren/)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /NVIDIA reports quarterly results/ });
    expect(link).toHaveAttribute("href", "https://example.com/results");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText("Company newsroom")).toBeInTheDocument();
    expect(screen.getByText("You hold NVDA")).toBeInTheDocument();
    expect(document.querySelector("time")).toHaveAttribute("dateTime", "2026-11-19T10:00:00Z");
    expect(screen.getByRole("button", { name: "Ask Oren" })).toBeInTheDocument();
  });

  it("labels a fallback feed honestly and says when coverage is partial", () => {
    renderPage({ feed: { ...baseFeed, selection: "latest", partial: true } });
    expect(screen.getByText("Latest stories about your holdings")).toBeInTheDocument();
    expect(screen.getByText(/Some coverage is unavailable/)).toBeInTheDocument();
    expect(screen.queryByText(/Selected by Oren/)).not.toBeInTheDocument();
  });

  it("has distinct empty states for no holdings and no recent news", () => {
    const first = renderPage({ feed: { ...baseFeed, items: [], state: "no_holdings" } });
    expect(screen.getByText("No stock holdings yet")).toBeInTheDocument();
    first.unmount();
    renderPage({ feed: { ...baseFeed, items: [], state: "no_news" } });
    expect(screen.getByText("No recent stories")).toBeInTheDocument();
  });

  it("shows a retry after a failed refresh instead of the old stories", async () => {
    renderPage({ error: true });
    expect(screen.getByRole("alert")).toHaveTextContent("News could not load");
    expect(screen.queryByText(story.headline)).not.toBeInTheDocument();
    await userEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Retry" }));
    expect(feedState.refetch).toHaveBeenCalled();
  });

  it("explains a wallet setup failure with a retry, while trending stays available", async () => {
    const createWallet = vi.fn(async () => {});
    renderPage({ user: { ready: true, authenticated: true, error: "Wallet setup failed", createWallet } });
    expect(screen.getByRole("alert")).toHaveTextContent("Wallet setup failed");
    await userEvent.click(screen.getByRole("button", { name: "Retry wallet setup" }));
    expect(createWallet).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: /Trending/ }));
    expect(screen.getByText(story.headline)).toBeInTheDocument();
  });

  it("hides private stories when signed out and offers public trending", async () => {
    renderPage({ user: { ready: true, authenticated: false } });
    expect(screen.getByText("Your portfolio has a story.")).toBeInTheDocument();
    expect(screen.queryByText(story.headline)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Browse trending/ }));
    expect(useExploreStore.getState().selectedScope).toBe("trending");
  });

  it("loads the personal feed for the current account and wallet, and drops it on sign-out", () => {
    const view = renderPage();
    expect(feedState.calls.at(-1)).toMatchObject({ scope: "for-you", identity: { userId: "owner", wallet: "wallet" } });
    auth.current = { ...signedIn, address: "other-wallet" };
    view.rerender(<ExplorePage />);
    expect(feedState.calls.at(-1)?.identity.wallet).toBe("other-wallet");
    const before = feedState.calls.length;
    auth.current = { ready: true, authenticated: false };
    view.rerender(<ExplorePage />);
    expect(feedState.calls).toHaveLength(before);
    expect(screen.queryByText(story.headline)).not.toBeInTheDocument();
  });

  it("asks Oren about a story with the current wallet, the article link and the news page context", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Ask Oren" }));
    expect(agent.newChat).toHaveBeenCalledWith("wallet");
    expect(agent.setPanelOpen).toHaveBeenCalledWith(true);
    const [prompt, wallet, context] = agent.sendMessage.mock.calls[0];
    expect(prompt).toContain(story.url);
    expect(wallet).toBe("wallet");
    expect(context).toEqual({ page: "explore" });
  });

  it("refuses a second question while one is sending", () => {
    agent.isSending = true;
    renderPage();
    expect(screen.getByRole("button", { name: "Ask Oren" })).toBeDisabled();
  });
});

describe("news feed service", () => {
  it("sends the session, no-store and the wallet for personal news, and checks cancellation after the token", async () => {
    const { getNewsFeed } = await vi.importActual<typeof import("@/services/news-feed-service")>("@/services/news-feed-service");
    const fetchMock = vi.fn(async () => Response.json({ items: [] }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const controller = new AbortController();
      await getNewsFeed("for-you", controller.signal, { wallet: "linked-wallet", getAccessToken: async () => "session" });
      const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
      expect(url.pathname).toMatch(/\/news\/for-you$/);
      expect(url.searchParams.get("walletAddress")).toBe("linked-wallet");
      expect(init.cache).toBe("no-store");
      expect(new Headers(init.headers).get("Authorization")).toBe("Bearer session");

      await expect(getNewsFeed("for-you", controller.signal, { wallet: "wallet", getAccessToken: async () => { controller.abort(); return "old-session"; } })).rejects.toThrow();
      await expect(getNewsFeed("for-you", new AbortController().signal, { wallet: "wallet", getAccessToken: async () => null })).rejects.toThrow();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await getNewsFeed("trending", new AbortController().signal);
      const [publicUrl, publicInit] = fetchMock.mock.calls[1] as unknown as [URL, RequestInit];
      expect(publicUrl.pathname).toMatch(/\/news\/trending$/);
      expect(publicUrl.search).toBe("");
      expect(new Headers(publicInit.headers).has("Authorization")).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

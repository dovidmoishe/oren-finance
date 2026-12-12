// @vitest-environment jsdom
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useContext, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthContext } from "@/components/auth/auth-context";
import { CardMaker } from "@/components/card/card-maker";
import { ApiError } from "@/services/api-client";
import type { XCard } from "@/types/x-card";
import { renderWithProviders } from "./support/render";

const apiRequest = vi.hoisted(() => vi.fn());
vi.mock("@/services/api-client", async (original) => ({ ...(await original<object>()), apiRequest }));
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const card: XCard = {
  id: "abcdefghijkl",
  number: 7,
  username: "Dave",
  name: "Dave",
  picks: [
    { assetId: "ttwo", ticker: "TTWO", name: "Take-Two", theme: "picked gaming", posts: 0 },
    { assetId: "spot", ticker: "SPOT", name: "Spotify", theme: "picked music", posts: 0 },
    { assetId: "sbux", ticker: "SBUX", name: "Starbucks", theme: "picked coffee", posts: 0 },
  ],
  source: "posts",
  postsRead: 30,
  createdAt: "2026-12-01T00:00:00.000Z",
};

/** Answers by path. The wall (read on load for the count) is empty unless a test says otherwise. */
function answer(routes: Record<string, unknown>) {
  const all: Record<string, unknown> = { "x-card/wall": { total: 0, cards: [] }, ...routes };
  apiRequest.mockImplementation(async (path: string) => {
    if (!(path in all)) throw new Error(`Unexpected request to ${path}`);
    const result = all[path];
    const next = Array.isArray(result) ? (result.length > 1 ? result.shift() : result[0]) : result;
    if (next instanceof Error) throw next;
    return next;
  });
}

async function make(username: string) {
  const field = screen.getByRole("textbox", { name: "X username" });
  await userEvent.clear(field);
  await userEvent.type(field, username);
  await userEvent.click(screen.getByRole("button", { name: "Make the card" }));
}

const postsBody = () => apiRequest.mock.calls.find(([path]) => path === "x-card")?.[1];
const postsCalls = () => apiRequest.mock.calls.filter(([path]) => path === "x-card").length;

describe("the X card maker", () => {
  beforeEach(() => {
    apiRequest.mockReset();
    push.mockReset();
  });
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("asks for a username, with nothing to connect or sign and nothing sent yet", () => {
    answer({});
    renderWithProviders(<CardMaker />);
    const field = screen.getByRole("textbox", { name: "X username" });
    expect(field).toHaveAttribute("autocomplete", "off");
    expect(field).toHaveAttribute("spellcheck", "false");
    expect(screen.queryByRole("button", { name: /Connect X/ })).not.toBeInTheDocument();
    expect(screen.getByText("Only an X username. Nothing to connect, nothing to sign.")).toBeInTheDocument();
    expect(postsCalls()).toBe(0);
  });

  it("links the wall with its live count once there are cards on it", async () => {
    answer({ "x-card/wall": { total: 1204, cards: [card] } });
    renderWithProviders(<CardMaker />);
    expect(await screen.findByRole("link", { name: "1,204 cards on the wall" })).toHaveAttribute("href", "/card/wall");
  });

  it("shows no count while the wall is empty or can't be read", async () => {
    answer({ "x-card/wall": new Error("API down") });
    renderWithProviders(<CardMaker />);
    await waitFor(() => expect(apiRequest).toHaveBeenCalledWith("x-card/wall", expect.anything()));
    expect(screen.queryByRole("link", { name: /on the wall/ })).not.toBeInTheDocument();
  });

  it("says when an account opted out, without offering interests", async () => {
    answer({ "x-card": { status: "opted_out" } });
    renderWithProviders(<CardMaker />);
    await make("dave");
    expect(await screen.findByText("@dave opted out of Oren cards.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Interests" })).not.toBeInTheDocument();
  });

  it("makes the card for a typed @handle, opens its page and remembers it as the last card", async () => {
    answer({ "x-card": { status: "ready", card } });
    const view = renderWithProviders(<CardMaker />);
    await make("@Dave");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/card/abcdefghijkl"));
    expect(postsBody()).toMatchObject({ method: "POST", body: { username: "Dave" } });
    // A visitor who isn't signed in sends no token: making a card is public.
    expect(postsBody()?.headers).toEqual({});

    view.unmount();
    renderWithProviders(<CardMaker />);
    expect(screen.getByRole("link", { name: /Your last card: @Dave/ })).toHaveAttribute("href", "/card/abcdefghijkl");
  });

  it("reads the handle from a pasted profile link", async () => {
    answer({ "x-card": { status: "ready", card } });
    renderWithProviders(<CardMaker />);
    await make("https://x.com/Dave/status/1?s=20");
    await waitFor(() => expect(postsBody()?.body).toEqual({ username: "Dave" }));
  });

  it("hints at what a username looks like and sends nothing for junk", async () => {
    answer({});
    renderWithProviders(<CardMaker />);
    await make("not a handle!");
    expect(screen.getByRole("alert")).toHaveTextContent("That doesn’t look like an X username.");
    expect(screen.getByRole("textbox", { name: "X username" })).toHaveAttribute("aria-invalid", "true");
    expect(postsCalls()).toBe(0);

    // Typing again clears the hint.
    await userEvent.type(screen.getByRole("textbox", { name: "X username" }), "x");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the server's refusal of a username as the same hint", async () => {
    answer({ "x-card": new ApiError("username must be an X username", 400) });
    renderWithProviders(<CardMaker />);
    await make("dave");
    expect(await screen.findByRole("alert")).toHaveTextContent("That doesn’t look like an X username.");
  });

  it("says when X has no such account, without offering interests", async () => {
    answer({ "x-card": { status: "not_found" } });
    renderWithProviders(<CardMaker />);
    await make("nobodyhere");
    expect(await screen.findByText("We couldn’t find @nobodyhere on X.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Interests" })).not.toBeInTheDocument();
  });

  it.each([
    [600, "Try again in 10 minutes."],
    [5400, "Try again in 2 hours."],
  ])("says when to try again after a limit (%i s), and offers nothing else", async (seconds, text) => {
    answer({ "x-card": { status: "limited", retryAfterSeconds: seconds } });
    renderWithProviders(<CardMaker />);
    await make("dave");
    expect(await screen.findByText("That’s a lot of new cards from here.")).toBeInTheDocument();
    expect(screen.getByText(new RegExp(text.replace(".", "\\.")))).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Interests" })).not.toBeInTheDocument();
  });

  it.each([
    ["no_posts", "We couldn’t read @dave’s posts."],
    ["no_match", "@dave’s posts didn’t point to any stock yet."],
    ["unavailable", "Reading X is off for now."],
  ])("explains %s and offers the interests picker", async (status, title) => {
    answer({ "x-card": { status } });
    renderWithProviders(<CardMaker />);
    await make("dave");
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Interests" })).toBeInTheDocument();
  });

  it("makes the interests card under the typed handle, crediting the referring card", async () => {
    window.history.replaceState(null, "", "/card?ref=zyxwvutsrqpo");
    answer({ "x-card": { status: "no_posts" }, "x-card/interests": { status: "ready", card: { ...card, source: "interests" } } });
    renderWithProviders(<CardMaker />);
    await make("@dave");

    const interests = await screen.findByRole("group", { name: "Interests" });
    for (const name of ["Gaming", "Music", "Coffee"]) await userEvent.click(within(interests).getByRole("button", { name }));
    expect(within(interests).getByRole("button", { name: "AI" })).toBeDisabled();
    expect(screen.getByText("3 of 3 picked")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Make the card" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/card/abcdefghijkl"));
    expect(postsBody()?.body).toEqual({ username: "dave", ref: "zyxwvutsrqpo" });
    expect(apiRequest).toHaveBeenCalledWith("x-card/interests", expect.objectContaining({
      method: "POST",
      body: { username: "dave", interests: ["gaming", "music", "coffee"], ref: "zyxwvutsrqpo" },
    }));
  });

  it("shows the limit when the interests card is limited too", async () => {
    answer({ "x-card": { status: "no_match" }, "x-card/interests": { status: "limited", retryAfterSeconds: 60 } });
    renderWithProviders(<CardMaker />);
    await make("dave");
    const interests = await screen.findByRole("group", { name: "Interests" });
    for (const name of ["Gaming", "Music", "Coffee"]) await userEvent.click(within(interests).getByRole("button", { name }));
    await userEvent.click(screen.getByRole("button", { name: "Make the card" }));
    expect(await screen.findByText("That’s a lot of new cards from here.")).toBeInTheDocument();
    expect(screen.getByText(/Try again in 1 minute\./)).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Interests" })).not.toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("goes back from the picker to the form with the handle still typed", async () => {
    answer({ "x-card": { status: "no_match" } });
    renderWithProviders(<CardMaker />);
    await make("dave");
    await userEvent.click(await screen.findByRole("button", { name: "Try another username" }));
    expect(screen.getByRole("textbox", { name: "X username" })).toHaveValue("dave");
  });

  it("retries a failed request for the same handle", async () => {
    answer({ "x-card": [new Error("API down"), { status: "ready", card }] });
    renderWithProviders(<CardMaker />);
    await make("dave");
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/card/abcdefghijkl"));
    expect(postsCalls()).toBe(2);
  });

  it("sends a signed-in visitor's token, so the card records who made it", async () => {
    answer({ "x-card": { status: "ready", card } });
    function SignedIn({ children }: { children: ReactNode }) {
      const auth = useContext(AuthContext);
      return <AuthContext.Provider value={{ ...auth, configured: true, authenticated: true, getAccessToken: async () => "token" }}>{children}</AuthContext.Provider>;
    }
    renderWithProviders(<SignedIn><CardMaker /></SignedIn>);
    await make("dave");
    await waitFor(() => expect(postsBody()?.headers).toEqual({ Authorization: "Bearer token" }));
  });
});

describe("waiting in line when reading X is busy", () => {
  beforeEach(() => {
    apiRequest.mockReset();
    push.mockReset();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => vi.useRealTimers());

  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const typeAndMake = async (user: ReturnType<typeof userEvent.setup>, username: string) => {
    const field = screen.getByRole("textbox", { name: "X username" });
    await user.clear(field);
    await user.type(field, username);
    await user.click(screen.getByRole("button", { name: "Make the card" }));
  };

  it("counts down and tries again by itself after 10 s, 20 s and 30 s, then offers interests", async () => {
    answer({ "x-card": { status: "busy", retryable: true } });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<CardMaker />);
    await typeAndMake(user, "dave");

    expect(await screen.findByText("Oren’s card press is busy.")).toBeInTheDocument();
    expect(screen.getByText("10s")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Interests" })).not.toBeInTheDocument();
    await wait(3_000);
    expect(screen.getByText("7s")).toBeInTheDocument();
    expect(postsCalls()).toBe(1);

    await wait(7_000);
    await waitFor(() => expect(postsCalls()).toBe(2));
    expect(await screen.findByText("20s")).toBeInTheDocument();
    await wait(20_000);
    await waitFor(() => expect(postsCalls()).toBe(3));
    expect(await screen.findByText("30s")).toBeInTheDocument();
    await wait(30_000);
    await waitFor(() => expect(postsCalls()).toBe(4));

    // Three waits used: the picker, and no more automatic tries.
    expect(await screen.findByRole("group", { name: "Interests" })).toBeInTheDocument();
    expect(screen.getByText("Reading X is paused for a moment.")).toBeInTheDocument();
    await wait(60_000);
    expect(postsCalls()).toBe(4);
  });

  it("opens the card when a retry finds room", async () => {
    answer({ "x-card": [{ status: "busy", retryable: true }, { status: "ready", card }] });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<CardMaker />);
    await typeAndMake(user, "dave");
    await screen.findByText("Oren’s card press is busy.");
    await wait(10_000);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/card/abcdefghijkl"));
  });

  it("lets people pick interests at any time, which cancels the retry", async () => {
    answer({ "x-card": { status: "busy", retryable: true } });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<CardMaker />);
    await typeAndMake(user, "dave");
    await user.click(await screen.findByRole("button", { name: "Pick three interests instead" }));
    expect(screen.getByRole("group", { name: "Interests" })).toBeInTheDocument();
    await wait(30_000);
    expect(postsCalls()).toBe(1);
  });

  it("cancels the wait when a new username is typed, and when the page is left", async () => {
    answer({ "x-card": { status: "busy", retryable: true } });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const view = renderWithProviders(<CardMaker />);
    await typeAndMake(user, "dave");
    await screen.findByText("Oren’s card press is busy.");
    await user.type(screen.getByRole("textbox", { name: "X username" }), "x");
    expect(screen.queryByText("Oren’s card press is busy.")).not.toBeInTheDocument();
    await wait(30_000);
    expect(postsCalls()).toBe(1);

    await user.click(screen.getByRole("button", { name: "Make the card" }));
    await screen.findByText("Oren’s card press is busy.");
    expect(apiRequest.mock.calls.filter(([path]) => path === "x-card").at(-1)?.[1]).toMatchObject({ body: { username: "davex" } });
    view.unmount();
    await wait(30_000);
    expect(postsCalls()).toBe(2);
  });

  it("goes straight to interests on a busy answer that may have cost something", async () => {
    // Without `retryable` the attempt may have been billed: retrying would use up the visitor's reads.
    answer({ "x-card": { status: "busy" } });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<CardMaker />);
    await typeAndMake(user, "dave");
    expect(await screen.findByRole("group", { name: "Interests" })).toBeInTheDocument();
    expect(screen.queryByText("Oren’s card press is busy.")).not.toBeInTheDocument();
    await wait(60_000);
    expect(postsCalls()).toBe(1);
  });

  it("never retries other answers by themselves", async () => {
    answer({ "x-card": { status: "no_posts" } });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<CardMaker />);
    await typeAndMake(user, "dave");
    await screen.findByRole("group", { name: "Interests" });
    await wait(60_000);
    expect(postsCalls()).toBe(1);
  });
});

describe("meanwhile on Oren", () => {
  const wallCard = (id: string, username: string, tickers: string[]) => ({ ...card, id, username, picks: tickers.map((ticker) => ({ assetId: ticker.toLowerCase(), ticker, name: ticker, posts: 1 })) });

  beforeEach(() => {
    apiRequest.mockReset();
    push.mockReset();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => vi.useRealTimers());

  it("rotates a line from the wall's newest cards every 4 s while the card is made", async () => {
    let finish: (value: unknown) => void = () => {};
    answer({ "x-card/wall": { total: 2, cards: [wallCard("aaaaaaaaaaaa", "maya", ["NVDA", "SBUX", "TSLA"]), wallCard("bbbbbbbbbbbb", "sam", ["AAPL"])] } });
    const routes = apiRequest.getMockImplementation();
    apiRequest.mockImplementation((path: string, options: unknown) => (path === "x-card" ? new Promise((resolve) => (finish = resolve)) : routes?.(path, options)));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<CardMaker />);
    await user.type(screen.getByRole("textbox", { name: "X username" }), "dave");
    await user.click(screen.getByRole("button", { name: "Make the card" }));

    expect(await screen.findByText("Meanwhile on Oren")).toBeInTheDocument();
    expect(screen.getByText("maya pulled $NVDA $SBUX $TSLA")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(screen.getByText("sam pulled $AAPL")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(screen.getByText("maya pulled $NVDA $SBUX $TSLA")).toBeInTheDocument();
    finish({ status: "ready", card });
  });

  it.each([
    ["empty", { total: 0, cards: [] }],
    ["failed", new Error("API down")],
  ])("shows nothing when the wall is %s", async (_, wall) => {
    answer({ "x-card/wall": wall });
    const routes = apiRequest.getMockImplementation();
    apiRequest.mockImplementation((path: string, options: unknown) => (path === "x-card" ? new Promise(() => {}) : routes?.(path, options)));
    renderWithProviders(<CardMaker />);
    await userEvent.type(screen.getByRole("textbox", { name: "X username" }), "dave");
    await userEvent.click(screen.getByRole("button", { name: "Make the card" }));
    expect(await screen.findByRole("list", { name: "Making the card" })).toBeInTheDocument();
    await waitFor(() => expect(apiRequest).toHaveBeenCalledWith("x-card/wall", expect.anything()));
    expect(screen.queryByText("Meanwhile on Oren")).not.toBeInTheDocument();
  });
});

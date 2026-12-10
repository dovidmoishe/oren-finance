import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useContext, type ReactNode } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthContext, type OrenAuth } from "@/components/auth/auth-context";
import { CardBasket } from "@/components/card/card-basket";
import { useCardBasket } from "@/hooks/use-card-basket";
import { ApiError } from "@/services/api-client";
import type { XCard } from "@/types/x-card";
import { renderWithProviders } from "./support/render";

const apiRequest = vi.hoisted(() => vi.fn());
vi.mock("@/services/api-client", async (original) => ({ ...(await original<object>()), apiRequest }));

const card: XCard = {
  id: "abcdefghijkl",
  number: 7,
  username: "dave",
  name: "Dave",
  picks: [
    { assetId: "nvda", ticker: "NVDA", name: "NVIDIA", theme: "late-night coding", posts: 6 },
    { assetId: "sbux", ticker: "SBUX", name: "Starbucks", theme: "coffee runs", posts: 4 },
    { assetId: "tsla", ticker: "TSLA", name: "Tesla", theme: "road trips", posts: 3 },
  ],
  source: "posts",
  postsRead: 30,
  basket: {
    source: "ai",
    weights: [
      { assetId: "nvda", weightPercent: 50, reason: "Most posts are about late-night coding." },
      { assetId: "sbux", weightPercent: 30 },
      { assetId: "tsla", weightPercent: 20 },
    ],
  },
  createdAt: "2026-12-01T00:00:00.000Z",
};

function Auth({ children, value }: { children: ReactNode; value: Partial<OrenAuth> }) {
  const auth = useContext(AuthContext);
  return <AuthContext.Provider value={{ ...auth, configured: true, ...value }}>{children}</AuthContext.Provider>;
}
const signedIn: Partial<OrenAuth> = { authenticated: true, userId: "did:privy:1", address: "wallet-1", getAccessToken: async () => "token" };

async function openSheet() {
  await userEvent.click(screen.getByRole("button", { name: "Build a basket from these stocks" }));
  return screen.getByRole("dialog", { name: "Build a basket" });
}

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  HTMLDialogElement.prototype.close = function close() { this.open = false; };
});

describe("building a basket from an X card", () => {
  beforeEach(() => {
    apiRequest.mockReset();
    window.sessionStorage.clear();
  });

  it("shows the card's split with its reasons and the preview amounts", async () => {
    renderWithProviders(<Auth value={signedIn}><CardBasket card={card} viewer="owner" /></Auth>);
    const sheet = await openSheet();
    expect(within(sheet).getByText("Split by your posts")).toBeInTheDocument();
    expect(within(sheet).getByText("Most posts are about late-night coding.")).toBeInTheDocument();
    expect(within(sheet).getByText("50% of the basket")).toBeInTheDocument();
    expect(within(sheet).getByText("$12.50")).toBeInTheDocument();
    expect(within(sheet).getByText("$7.50")).toBeInTheDocument();
    expect(within(sheet).getByText("$5.00")).toBeInTheDocument();
    expect(within(sheet).getByText("For fun, not a recommendation.")).toBeInTheDocument();
  });

  it("names the card's owner for visitors", async () => {
    renderWithProviders(<Auth value={signedIn}><CardBasket card={card} viewer="visitor" /></Auth>);
    const sheet = await openSheet();
    expect(within(sheet).getByText("Split by @dave’s posts")).toBeInTheDocument();
  });

  it("blocks an amount below $1 per kept stock, and shows no amounts for an invalid one", async () => {
    renderWithProviders(<Auth value={signedIn}><CardBasket card={card} viewer="owner" /></Auth>);
    const sheet = await openSheet();
    const amount = within(sheet).getByLabelText("Total amount (USD)");
    await userEvent.clear(amount);
    await userEvent.type(amount, "2");
    // Not while typing: the minimum shows once the field is left, politely rather than as an alert.
    expect(within(sheet).queryByText(/Enter at least/)).not.toBeInTheDocument();
    await userEvent.tab();
    const message = within(sheet).getByText("Enter at least $3.00: $1 for each stock you keep.");
    expect(message).toHaveAttribute("aria-live", "polite");
    expect(within(sheet).queryByRole("alert")).not.toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "Continue" })).toBeDisabled();

    // Two stocks need only $2.
    await userEvent.click(within(sheet).getByRole("checkbox", { name: /TSLA/ }));
    expect(within(sheet).queryByText(/Enter at least/)).not.toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "Continue" })).toBeEnabled();

    await userEvent.clear(amount);
    expect(within(sheet).getAllByText("—")).toHaveLength(3);
    expect(within(sheet).queryByText("$0.00")).not.toBeInTheDocument();

    // An unreadable amount says so at once, without waiting for blur.
    await userEvent.type(amount, "1,0000");
    expect(within(sheet).getByText("Use a dot for cents, like 12.50.")).toBeInTheDocument();
  });

  it("renormalises unticked stocks and sends the kept ones to the card's basket endpoint", async () => {
    apiRequest.mockResolvedValue({
      basket: {
        id: "basket-1",
        totalAmountUsd: 50,
        createdAt: "2026-12-09T00:00:00.000Z",
        allocations: [{ assetId: "nvda", ticker: "NVDA", name: "NVIDIA", amountUsd: 50, weightPercent: 100 }],
        thesis: "The server thesis, in English.",
      },
      dropped: [{ assetId: "sbux", ticker: "SBUX", name: "Starbucks" }],
    });
    renderWithProviders(<Auth value={signedIn}><CardBasket card={card} viewer="owner" /></Auth>);
    const sheet = await openSheet();
    await userEvent.click(within(sheet).getByRole("checkbox", { name: /TSLA/ }));
    expect(within(sheet).getByText("63% of the basket")).toBeInTheDocument();
    expect(within(sheet).getByText("Left out")).toBeInTheDocument();

    await userEvent.click(within(sheet).getByRole("button", { name: "$50" }));
    await userEvent.click(within(sheet).getByRole("button", { name: "Continue" }));

    await waitFor(() => expect(apiRequest).toHaveBeenCalledOnce());
    const [path, options] = apiRequest.mock.calls[0];
    expect(path).toBe("x-card/abcdefghijkl/basket");
    expect(options).toMatchObject({ method: "POST", body: { amountUsd: 50, assetIds: ["nvda", "sbux"] }, headers: { Authorization: "Bearer token" } });

    // The server's basket replaces the preview, says which kept stock it left out, and
    // describes itself from the card in the visitor's language rather than the server's English.
    expect(await within(sheet).findByText("The stocks on @dave’s X card, split by how much their posts point to each.")).toBeInTheDocument();
    expect(within(sheet).queryByText(/server thesis/)).not.toBeInTheDocument();
    expect(await within(sheet).findByText("Not available to trade right now, so left out: SBUX")).toBeInTheDocument();

    // Review hands over to the shared basket review, which prepares and signs each stock.
    await userEvent.click(within(sheet).getByRole("button", { name: /Review mix/ }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Review basket" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review first stock" })).toBeEnabled();
    expect(screen.getByText("For fun, not a recommendation.")).toBeInTheDocument();
    expect(screen.getByText("Not available to trade right now, so left out: SBUX")).toBeInTheDocument();
  });

  it("explains known refusals in the visitor's language", async () => {
    apiRequest.mockRejectedValue(new ApiError("Too many requests. Try again shortly.", 429));
    renderWithProviders(<Auth value={signedIn}><CardBasket card={card} viewer="owner" /></Auth>);
    const sheet = await openSheet();
    await userEvent.click(within(sheet).getByRole("button", { name: "Continue" }));
    expect(await within(sheet).findByRole("alert")).toHaveTextContent("Too many tries. Try again in a moment.");
  });

  it("asks an X-only account for an email, then reopens the sheet when Privy's window closes", async () => {
    const linkEmail = vi.fn();
    const xOnly: Partial<OrenAuth> = { authenticated: true, userId: "did:privy:1", walletNeedsEmail: true, walletPreparing: false, linkEmail };
    const view = renderWithProviders(<Auth value={xOnly}><CardBasket card={card} viewer="visitor" /></Auth>);
    const sheet = await openSheet();
    expect(within(sheet).queryByText("Setting up your wallet")).not.toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: "Add email" }));
    expect(linkEmail).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    view.rerender(<Auth value={{ ...xOnly, signInOpen: true }}><CardBasket card={card} viewer="visitor" /></Auth>);
    // Email linked: the session now prepares the wallet, and the sheet comes back.
    view.rerender(<Auth value={{ ...xOnly, signInOpen: false, walletNeedsEmail: false, walletPreparing: true, email: "dave@example.test" }}><CardBasket card={card} viewer="visitor" /></Auth>);
    const reopened = await screen.findByRole("dialog", { name: "Build a basket" });
    expect(within(reopened).getByRole("button", { name: /Setting up your wallet/ })).toBeDisabled();
  });

  it("offers Add money once the wallet is ready", async () => {
    const openDeposit = vi.fn();
    renderWithProviders(<Auth value={{ ...signedIn, openDeposit }}><CardBasket card={card} viewer="owner" /></Auth>);
    const sheet = await openSheet();
    expect(within(sheet).getByText(/Buying uses USDC in your wallet/)).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: "Add money" }));
    expect(openDeposit).toHaveBeenCalledOnce();
  });

  it("shows Add money here only while it was asked for here", async () => {
    const openDeposit = vi.fn();
    function Probe() {
      const state = useCardBasket(card, "owner");
      return <button onClick={state.addMoney} type="button">{state.depositOpen ? "deposit shown" : "deposit hidden"}</button>;
    }
    const ui = (depositOpen: boolean) => <Auth value={{ ...signedIn, openDeposit, depositOpen }}><Probe /></Auth>;
    const view = renderWithProviders(ui(false));
    await userEvent.click(screen.getByRole("button"));
    expect(openDeposit).toHaveBeenCalledOnce();
    // The session opens it a render later, then closes it.
    view.rerender(ui(true));
    expect(screen.getByRole("button")).toHaveTextContent("deposit shown");
    view.rerender(ui(false));
    expect(screen.getByRole("button")).toHaveTextContent("deposit hidden");
    // A deposit queued later by sign-in belongs to the app shell, not this page.
    view.rerender(ui(true));
    expect(screen.getByRole("button")).toHaveTextContent("deposit hidden");
  });

  it("forgets the saved sheet when sign-in is closed without signing in", async () => {
    const open = vi.fn();
    const signedOut: Partial<OrenAuth> = { authenticated: false, open };
    const view = renderWithProviders(<Auth value={signedOut}><CardBasket card={card} viewer="visitor" /></Auth>);
    const sheet = await openSheet();
    await userEvent.click(within(sheet).getByRole("button", { name: "Sign in to continue" }));
    expect(window.sessionStorage.getItem("oren.card.basket")).not.toBeNull();
    view.rerender(<Auth value={{ ...signedOut, signInOpen: true }}><CardBasket card={card} viewer="visitor" /></Auth>);
    view.rerender(<Auth value={{ ...signedOut, signInOpen: false }}><CardBasket card={card} viewer="visitor" /></Auth>);
    await waitFor(() => expect(window.sessionStorage.getItem("oren.card.basket")).toBeNull(), { timeout: 3000 });
  });

  it("shows the server's reason when it refuses the basket", async () => {
    apiRequest.mockRejectedValue(new ApiError("amountUsd must be at most 500", 400));
    renderWithProviders(<Auth value={signedIn}><CardBasket card={card} viewer="owner" /></Auth>);
    const sheet = await openSheet();
    await userEvent.click(within(sheet).getByRole("button", { name: "Continue" }));
    expect(await within(sheet).findByText("amountUsd must be at most 500")).toBeInTheDocument();
  });

  it("asks a signed-out visitor to sign in and remembers the sheet for this card", async () => {
    const open = vi.fn();
    renderWithProviders(<Auth value={{ authenticated: false, open }}><CardBasket card={card} viewer="visitor" /></Auth>);
    const sheet = await openSheet();
    await userEvent.click(within(sheet).getByRole("checkbox", { name: /SBUX/ }));
    await userEvent.click(within(sheet).getByRole("button", { name: "Sign in to continue" }));
    expect(open).toHaveBeenCalledOnce();
    expect(apiRequest).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(JSON.parse(window.sessionStorage.getItem("oren.card.basket") ?? "{}")).toMatchObject({ cardId: card.id, amount: "25", unticked: ["sbux"] });
  });

  it("reopens the sheet as it was left once the visitor is signed in", async () => {
    window.sessionStorage.setItem("oren.card.basket", JSON.stringify({ cardId: card.id, amount: "40", unticked: ["sbux"], at: Date.now() }));
    renderWithProviders(<Auth value={signedIn}><CardBasket card={card} viewer="visitor" /></Auth>);
    const sheet = await screen.findByRole("dialog", { name: "Build a basket" });
    expect(within(sheet).getByLabelText("Total amount (USD)")).toHaveValue("40");
    expect(within(sheet).getByRole("checkbox", { name: /SBUX/ })).not.toBeChecked();
    expect(window.sessionStorage.getItem("oren.card.basket")).toBeNull();
  });
});

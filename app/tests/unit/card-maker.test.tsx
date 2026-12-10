import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useContext, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthContext } from "@/components/auth/auth-context";
import { CardMaker } from "@/components/card/card-maker";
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
    { assetId: "ttwo", ticker: "TTWO", name: "Take-Two", theme: "picked gaming", posts: 0 },
    { assetId: "spot", ticker: "SPOT", name: "Spotify", theme: "picked music", posts: 0 },
    { assetId: "sbux", ticker: "SBUX", name: "Starbucks", theme: "picked coffee", posts: 0 },
  ],
  source: "interests",
  postsRead: 0,
  createdAt: "2026-12-01T00:00:00.000Z",
};

function SignedIn({ children, linkX = () => {}, error }: { children: ReactNode; linkX?: () => void; error?: string }) {
  const auth = useContext(AuthContext);
  const value = { ...auth, configured: true, authenticated: true, userId: "did:privy:1", x: { username: "dave" }, linkX, error, getAccessToken: async () => "token" };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function answer(routes: Record<string, unknown>) {
  apiRequest.mockImplementation(async (path: string) => {
    if (!(path in routes)) throw new Error(`Unexpected request to ${path}`);
    return routes[path];
  });
}

describe("the X card maker", () => {
  beforeEach(() => {
    // A desktop with a mouse: share actions show inline, without the phone menu or share sheet.
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  });

  it("asks a signed-out visitor to connect X", () => {
    renderWithProviders(<CardMaker />);
    expect(screen.getByRole("button", { name: "Connect X" })).toBeEnabled();
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it("signs a new visitor up with X alone, without the Oren sign-in first", async () => {
    const signInWithX = vi.fn();
    const open = vi.fn();
    function SignedOut({ children }: { children: ReactNode }) {
      const auth = useContext(AuthContext);
      return <AuthContext.Provider value={{ ...auth, configured: true, signInWithX, open }}>{children}</AuthContext.Provider>;
    }
    renderWithProviders(<SignedOut><CardMaker /></SignedOut>);
    await userEvent.click(screen.getByRole("button", { name: "Connect X" }));
    expect(signInWithX).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Already have an Oren account? Sign in first" }));
    expect(open).toHaveBeenCalledOnce();
  });

  it("offers interests when the posts can't be read, then shows the card", async () => {
    answer({ "x-card/me": { xLinked: true }, "x-card": { status: "no_posts" }, "x-card/interests": { status: "ready", card } });
    renderWithProviders(<SignedIn><CardMaker /></SignedIn>);

    await userEvent.click(await screen.findByRole("button", { name: "Make my card as @dave" }));
    expect(await screen.findByText("We couldn’t read your posts.")).toBeInTheDocument();

    const interests = screen.getByRole("group", { name: "Interests" });
    const make = screen.getByRole("button", { name: "Make my card" });
    for (const name of ["Gaming", "Music", "Coffee"]) await userEvent.click(within(interests).getByRole("button", { name }));
    expect(within(interests).getByRole("button", { name: "AI" })).toBeDisabled();
    expect(screen.getByText("3 of 3 picked")).toBeInTheDocument();

    await userEvent.click(make);
    expect(apiRequest).toHaveBeenCalledWith("x-card/interests", expect.objectContaining({ method: "POST", body: { interests: ["gaming", "music", "coffee"] } }));
    expect(await screen.findByRole("heading", { name: /You pulled/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Read my posts instead" })).toBeInTheDocument();
  });

  it("sends someone without X linked to link it", async () => {
    const linkX = vi.fn();
    answer({ "x-card/me": { xLinked: false } });
    renderWithProviders(<SignedIn linkX={linkX}><CardMaker /></SignedIn>);
    await userEvent.click(await screen.findByRole("button", { name: "Connect X" }));
    expect(linkX).toHaveBeenCalledOnce();
  });

  it("deletes the card and starts over", async () => {
    answer({ "x-card/me": { xLinked: true, card }, [`x-card/${card.id}`]: { ok: true } });
    renderWithProviders(<SignedIn><CardMaker /></SignedIn>);
    const remove = await screen.findByRole("button", { name: "Delete my card" });
    await userEvent.click(remove);
    await userEvent.click(screen.getByRole("button", { name: "Delete it for good?" }));
    expect(await screen.findByRole("button", { name: "Make my card as @dave" })).toBeInTheDocument();
  });

  it("says why when linking X failed instead of looping back to Connect X", async () => {
    answer({ "x-card/me": { xLinked: false } });
    renderWithProviders(<SignedIn error="Could not link this account."><CardMaker /></SignedIn>);
    expect(await screen.findByRole("alert")).toHaveTextContent("If this X account already belongs to another Oren account");
  });

  it("retries a failed status check as a check, never as a paid X read", async () => {
    let checks = 0;
    apiRequest.mockImplementation(async (path: string) => {
      if (path !== "x-card/me") throw new Error(`Unexpected request to ${path}`);
      checks += 1;
      if (checks === 1) throw new Error("API down");
      return { xLinked: true };
    });
    renderWithProviders(<SignedIn><CardMaker /></SignedIn>);
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }, { timeout: 8000 }));
    expect(await screen.findByRole("button", { name: "Make my card as @dave" })).toBeInTheDocument();
    expect(apiRequest).not.toHaveBeenCalledWith("x-card", expect.anything());
  }, 15_000);
});

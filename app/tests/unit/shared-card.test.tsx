// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SharedCardIntro } from "@/components/card/shared-card-copy";
import type { XCard } from "@/types/x-card";
import { renderWithProviders } from "./support/render";

const card: XCard = {
  id: "abcdefghijkl",
  number: 7,
  username: "dave",
  name: "Dave",
  picks: [{ assetId: "nvda", ticker: "NVDA", name: "NVIDIA", posts: 3 }],
  source: "posts",
  postsRead: 30,
  createdAt: "2026-12-01T00:00:00.000Z",
};

describe("the shared card page", () => {
  beforeEach(() => {
    // A desktop with a mouse: share actions show inline, without the phone menu or share sheet.
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  });

  it("invites a visitor to make their own card, crediting this one, and to post this one", () => {
    renderWithProviders(<SharedCardIntro card={card} />);
    expect(screen.getByRole("heading", { name: /@dave’s timeline/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Make your card" })).toHaveAttribute("href", "/card?ref=abcdefghijkl");
    const post = new URL(screen.getByRole("link", { name: "Post on X" }).getAttribute("href") ?? "");
    expect(post.searchParams.get("text")).toMatch(/^dave's X timeline in stocks, by @orenfinance_/);
    expect(post.searchParams.get("url")).toBe("https://oren.finance/card?ref=abcdefghijkl");
    expect(screen.getByRole("link", { name: "Download image" })).toHaveAttribute("href", "/card/abcdefghijkl/image?download=1");
  });

  it("leads with sharing for whoever just made the card in this browser", () => {
    window.localStorage.setItem("oren.card.last", JSON.stringify({ id: card.id, username: "dave" }));
    renderWithProviders(<SharedCardIntro card={card} />);
    expect(screen.getByRole("heading", { name: /You pulled/ })).toBeInTheDocument();
    const post = screen.getByRole("link", { name: "Post on X" });
    expect(post).toHaveAttribute("href", expect.stringContaining("x.com/intent/post"));
    // Made here, so the post speaks in the first person.
    expect(new URL(post.getAttribute("href") ?? "").searchParams.get("text")).toMatch(/^my X timeline in stocks, by @orenfinance_/);
    expect(screen.getByRole("link", { name: "Download image" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Make another card" })).toHaveAttribute("href", "/card");
  });

  it("speaks in the first person on a remade card for a handle this browser made a card for", () => {
    window.localStorage.setItem("oren.card.last", JSON.stringify({ id: "zzzzzzzzzzzz", username: "someone" }));
    window.localStorage.setItem("oren.card.handles", JSON.stringify(["someone", "dave"]));
    renderWithProviders(<SharedCardIntro card={{ ...card, username: "Dave" }} />);
    const post = screen.getByRole("link", { name: "Post on X" });
    expect(new URL(post.getAttribute("href") ?? "").searchParams.get("text")).toMatch(/^my X timeline in stocks/);
  });

  it("treats unreadable storage as a visitor", () => {
    Object.defineProperty(globalThis, "localStorage", { value: { getItem() { throw new Error("blocked"); } }, configurable: true, writable: true });
    renderWithProviders(<SharedCardIntro card={card} />);
    expect(screen.getByRole("link", { name: "Make your card" })).toBeInTheDocument();
  });
});

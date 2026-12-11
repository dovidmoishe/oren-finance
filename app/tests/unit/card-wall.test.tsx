// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CardWall } from "@/components/card/card-wall";
import type { XCard } from "@/types/x-card";
import { renderWithProviders } from "./support/render";

const apiRequest = vi.hoisted(() => vi.fn());
vi.mock("@/services/api-client", async (original) => ({ ...(await original<object>()), apiRequest }));

const card = (n: number, username: string): XCard => ({
  id: `card${String(n).padStart(8, "0")}`,
  number: n,
  username,
  name: username,
  label: `Label ${n}`,
  picks: [{ assetId: "nvda", ticker: "NVDA", name: "NVIDIA", theme: "GPUs", posts: 4 }],
  source: "posts",
  postsRead: 30,
  createdAt: "2026-12-01T00:00:00.000Z",
});

const wallCalls = () => apiRequest.mock.calls.filter(([path]) => path === "x-card/wall");

describe("the card wall", () => {
  beforeEach(() => {
    apiRequest.mockReset();
  });

  it("shows the live total and a grid of cards that open their pages", async () => {
    apiRequest.mockResolvedValue({ total: 1204, cards: [card(2, "maya"), card(1, "sam")] });
    renderWithProviders(<CardWall />);
    expect(await screen.findByRole("heading", { name: /1,204 X timelines/ })).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Cards on the wall" });
    expect(within(list).getByRole("link", { name: "Open @maya’s card" })).toHaveAttribute("href", "/card/card00000002");
    expect(within(list).getAllByRole("link", { name: /^Open @/ })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Want your card off the wall?" })).toHaveAttribute("href", "/card/opt-out");
  });

  it("loads the next page with the cursor, keeping each card once", async () => {
    apiRequest
      .mockResolvedValueOnce({ total: 3, cards: [card(3, "maya"), card(2, "sam")], next: "cursor-2" })
      .mockResolvedValueOnce({ total: 3, cards: [card(2, "sam"), card(1, "lee")] });
    renderWithProviders(<CardWall />);
    await userEvent.click(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("link", { name: "Open @lee’s card" })).toBeInTheDocument();
    expect(wallCalls()[1]?.[1]).toMatchObject({ query: { before: "cursor-2" } });
    expect(wallCalls()[0]?.[1]).toMatchObject({ query: { before: undefined } });
    expect(screen.getAllByRole("link", { name: /Open @/ })).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
  });

  it("says so when a further page fails, keeping the cards it has", async () => {
    apiRequest.mockResolvedValueOnce({ total: 3, cards: [card(3, "maya")], next: "cursor-2" }).mockRejectedValueOnce(new Error("API down"));
    renderWithProviders(<CardWall />);
    await userEvent.click(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("More cards didn’t load. Try again.");
    expect(screen.getByRole("link", { name: "Open @maya’s card" })).toBeInTheDocument();
  });

  it("invites the first card when the wall is empty", async () => {
    apiRequest.mockResolvedValue({ total: 0, cards: [] });
    renderWithProviders(<CardWall />);
    expect(await screen.findByText("The wall is empty so far.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Make a card" })).toHaveAttribute("href", "/card");
    expect(screen.getByRole("heading", { name: /0 X timelines/ })).toBeInTheDocument();
  });

  it("offers a retry when the wall can't load", async () => {
    apiRequest.mockRejectedValueOnce(new Error("API down")).mockResolvedValueOnce({ total: 1, cards: [card(1, "maya")] });
    renderWithProviders(<CardWall />);
    expect(await screen.findByText("The wall didn’t load.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^X timelines/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("link", { name: "Open @maya’s card" })).toBeInTheDocument());
  });

  it("treats a malformed answer as a failure", async () => {
    apiRequest.mockResolvedValue({ total: "many", cards: [] });
    renderWithProviders(<CardWall />);
    expect(await screen.findByText("The wall didn’t load.")).toBeInTheDocument();
  });
});

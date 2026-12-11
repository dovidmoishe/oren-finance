// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CardOptOut } from "@/components/card/card-opt-out";
import { queryKeys } from "@/lib/query/keys";
import { ApiError } from "@/services/api-client";
import { renderWithProviders } from "./support/render";

const apiRequest = vi.hoisted(() => vi.fn());
vi.mock("@/services/api-client", async (original) => ({ ...(await original<object>()), apiRequest }));

async function optOut(username: string) {
  await userEvent.type(screen.getByRole("textbox", { name: "X username" }), username);
  await userEvent.click(screen.getByRole("button", { name: "Opt out" }));
}

describe("opting a handle out of cards", () => {
  beforeEach(() => {
    apiRequest.mockReset();
  });

  it("says what opting out does before anything is sent", () => {
    renderWithProviders(<CardOptOut />);
    expect(screen.getByText(/Oren only reads public X posts/)).toBeInTheDocument();
    expect(screen.getByText("Deletes every card made under it.")).toBeInTheDocument();
    expect(screen.getByText("Takes it off the wall.")).toBeInTheDocument();
    expect(screen.getByText("Stops Oren from reading its posts again.")).toBeInTheDocument();
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it("opts out a typed handle and confirms it", async () => {
    apiRequest.mockResolvedValue({ ok: true });
    renderWithProviders(<CardOptOut />);
    await optOut("@dave");
    expect(await screen.findByText("@dave is opted out.")).toBeInTheDocument();
    expect(apiRequest).toHaveBeenCalledWith("x-card/opt-out", expect.objectContaining({ method: "POST", body: { username: "dave" } }));
  });

  it("drops the cached wall, so the opted-out cards aren't shown on the next visit", async () => {
    apiRequest.mockResolvedValue({ ok: true });
    const { client } = renderWithProviders(<CardOptOut />);
    client.setQueryData(queryKeys.card.wall(), { pages: [{ total: 1, cards: [] }], pageParams: [undefined] });
    await optOut("dave");
    await screen.findByText("@dave is opted out.");
    expect(client.getQueryData(queryKeys.card.wall())).toBeUndefined();
  });

  it("hints at a username for junk without sending it, and for the server's 400", async () => {
    renderWithProviders(<CardOptOut />);
    await optOut("not a handle!");
    expect(screen.getByRole("alert")).toHaveTextContent("That doesn’t look like an X username.");
    expect(apiRequest).not.toHaveBeenCalled();

    apiRequest.mockImplementation(async () => {
      throw new ApiError("bad username", 400);
    });
    await userEvent.clear(screen.getByRole("textbox", { name: "X username" }));
    await optOut("dave");
    expect(await screen.findByRole("alert")).toHaveTextContent("That doesn’t look like an X username.");
  });

  it("asks to wait when limited", async () => {
    apiRequest.mockImplementation(async () => {
      throw new ApiError("Too many requests", 429);
    });
    renderWithProviders(<CardOptOut />);
    await optOut("dave");
    expect(await screen.findByText("Too many tries. Try again in a moment.")).toBeInTheDocument();
  });

  it("says it didn't work on any other failure or an unexpected answer", async () => {
    apiRequest.mockResolvedValue({ ok: false });
    renderWithProviders(<CardOptOut />);
    await optOut("dave");
    expect(await screen.findByText("The handle wasn’t opted out. Try again.")).toBeInTheDocument();
  });
});

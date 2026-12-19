// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TelegramSettings } from "@/components/settings/telegram-settings";
import { queryKeys } from "@/lib/query/keys";
import { renderWithProviders } from "./support/render";

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  code: vi.fn(),
  unlink: vi.fn(),
  trading: vi.fn(),
  token: vi.fn(async () => "jwt"),
}));

vi.mock("@/services/telegram-service", () => ({
  getTelegramLink: mocks.status,
  createTelegramLinkCode: mocks.code,
  deleteTelegramLink: mocks.unlink,
  setTelegramTrading: mocks.trading,
}));

const render = () => renderWithProviders(<TelegramSettings userId="user-1" getAccessToken={mocks.token} />);

describe("TelegramSettings", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mocks.status.mockReset();
    mocks.code.mockReset();
    mocks.unlink.mockReset();
    mocks.trading.mockReset();
  });

  it("connects an unlinked account by opening the bot with a fresh code", async () => {
    mocks.status.mockResolvedValue({ enabled: true, linked: false });
    const url = "https://t.me/OrenBot?start=abc";
    mocks.code.mockResolvedValue({ url, expiresAt: new Date(Date.now() + 600_000).toISOString() });
    const tab = { opener: {}, location: { href: "" }, close: vi.fn() };
    const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    render();
    fireEvent.click(await screen.findByRole("button", { name: "Connect Telegram" }));
    await waitFor(() => expect(tab.location.href).toBe(url));
    expect(open).toHaveBeenCalledTimes(1);
    expect(tab.opener).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("Press Start in Telegram");
    expect(screen.queryByRole("button", { name: "Disconnect" })).not.toBeInTheDocument();
  });

  // Catches Settings still saying "Press Start" after the code stopped working.
  it("stops waiting and asks for a new link once the code expires", async () => {
    mocks.status.mockResolvedValue({ enabled: true, linked: false });
    mocks.code.mockResolvedValue({ url: "https://t.me/OrenBot?start=abc", expiresAt: new Date(Date.now() + 50).toISOString() });
    vi.spyOn(window, "open").mockReturnValue({ opener: {}, location: { href: "" }, close: vi.fn() } as unknown as Window);
    render();
    fireEvent.click(await screen.findByRole("button", { name: "Connect Telegram" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("That link expired. Connect again for a new one."));
  });

  it("shows the username for a linked account and disconnects it", async () => {
    mocks.status.mockResolvedValue({ enabled: true, linked: true, username: "ada" });
    mocks.unlink.mockResolvedValue({ linked: false });
    render();
    expect(await screen.findByText("Connected as @ada")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(await screen.findByRole("button", { name: "Connect Telegram" })).toBeInTheDocument();
    expect(mocks.unlink).toHaveBeenCalledTimes(1);
    expect(mocks.code).not.toHaveBeenCalled();
  });

  it("stays hidden while Telegram is off on the server", async () => {
    mocks.status.mockResolvedValue({ enabled: false, linked: false });
    const { container, client } = render();
    // Wait for the answer itself: the row is also empty while it loads.
    await waitFor(() => expect(client.getQueryData(queryKeys.account.telegram("user-1"))).toEqual({ enabled: false, linked: false }));
    expect(container).toBeEmptyDOMElement();
  });

  // Catches the switch acting on stale state, a refusal without a way to set
  // up the grant, and signing in chat shown as on after it was turned off.
  it("turns trading in chat on until its expiry, and points to grant setup when refused", async () => {
    const linked = { enabled: true, linked: true, username: "ada" };
    mocks.status.mockResolvedValue({ ...linked, trading: { enabled: false } });
    const { ApiError } = await import("@/services/api-client");
    mocks.trading.mockRejectedValueOnce(new ApiError("Set up a grant", 409, {}));
    render();
    expect(await screen.findByText(/approved in Oren, one at a time/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Trade in chat" }));
    expect(await screen.findByRole("link", { name: "Set it up" })).toHaveAttribute("href", "/settings/mcp#chat-trading");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    mocks.trading.mockResolvedValueOnce({ ...linked, trading: { enabled: true, until: "2026-12-26T12:00:00.000Z" } });
    fireEvent.click(screen.getByRole("button", { name: "Trade in chat" }));
    expect(await screen.findByText(/within your signing limits, until Dec 26, 2026/)).toBeInTheDocument();
    expect(mocks.trading).toHaveBeenLastCalledWith(mocks.token, true);

    mocks.trading.mockResolvedValueOnce({ ...linked, trading: { enabled: false } });
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    expect(await screen.findByText(/approved in Oren, one at a time/)).toBeInTheDocument();
    expect(mocks.trading).toHaveBeenLastCalledWith(mocks.token, false);
  });
});

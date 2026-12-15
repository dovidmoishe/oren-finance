// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrenAuth } from "@/components/auth/auth-context";
import { renderWithProviders } from "./support/render";

const auth = vi.hoisted(() => ({ current: {} as Partial<OrenAuth> }));
vi.mock("@/components/auth/auth-context", () => ({ useOrenAuth: () => auth.current }));
vi.mock("@/components/language/language-menu", () => ({ LanguageMenu: () => null }));
vi.mock("@/lib/use-consent", () => ({ useConsent: () => "undecided" }));

const { AccountSettings } = await import("@/components/settings/account-settings");

function signedIn(override: Partial<OrenAuth> = {}) {
  auth.current = {
    ready: true, configured: true, authenticated: true, busy: false, userId: "alice",
    address: "11111111111111111111111111111111", walletKind: "external", walletConnected: false,
    wallets: [{ address: "11111111111111111111111111111111", label: "Phantom" }],
    linkEmail: vi.fn(), connectWallet: vi.fn(), linkWallet: vi.fn(), selectWallet: vi.fn(),
    ...override,
  };
  return auth.current;
}

beforeEach(() => {
  auth.current = {};
});

describe("account settings", () => {
  it("lets a wallet-only account add an email and reconnect without another signup", async () => {
    const user = userEvent.setup();
    const current = signedIn();
    renderWithProviders(<AccountSettings />);
    expect(screen.getByText("No email linked")).toBeInTheDocument();
    expect(screen.getByText(/Notifications stay off/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add email" }));
    await user.click(screen.getByRole("button", { name: "Reconnect wallet" }));
    await user.click(screen.getByRole("button", { name: "Link another wallet" }));
    expect(current.linkEmail).toHaveBeenCalledTimes(1);
    expect(current.connectWallet).toHaveBeenCalledTimes(1);
    expect(current.linkWallet).toHaveBeenCalledTimes(1);
  });

  it("shows the linked email and a connected wallet without the linking prompts", () => {
    signedIn({ email: "linked@example.test", walletConnected: true });
    renderWithProviders(<AccountSettings />);
    expect(screen.getByText("linked@example.test")).toBeInTheDocument();
    expect(screen.queryByText("No email linked")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add email" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reconnect wallet" })).not.toBeInTheDocument();
  });

  it("opens Oren reviews without including account details in the URL or referrer", () => {
    signedIn({ email: "owner@example.test" });
    renderWithProviders(<AccountSettings />);
    const reviews = screen.getByRole("link", { name: /review oren/i });
    expect(reviews).toHaveAttribute("href", "https://fairscale.xyz/business/orenfinance?tab=reviews");
    expect(reviews).toHaveAttribute("rel", "noopener noreferrer");
    expect(reviews).toHaveAttribute("target", "_blank");
  });

  it("offers an explicit selector when the account has several wallets", async () => {
    const user = userEvent.setup();
    const current = signedIn({
      wallets: [{ address: "external", label: "Phantom" }, { address: "embedded", label: "Privy" }],
      address: "external",
    });
    renderWithProviders(<AccountSettings />);
    const select = screen.getByRole("combobox", { name: "Wallet" });
    expect(select).toHaveValue("external");
    expect(screen.getByRole("option", { name: /Phantom/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Privy/ })).toBeInTheDocument();
    await user.selectOptions(select, "embedded");
    expect(current.selectWallet).toHaveBeenCalledWith("embedded");
  });
});

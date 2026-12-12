// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrenAuth } from "@/components/auth/auth-context";
import en from "@/i18n/messages/en.json";
import { renderWithProviders } from "./support/render";

/** Signed-out pages while sign-in restores, and after the restore failed or timed out. */
const auth = vi.hoisted(() => ({ current: {} as Partial<OrenAuth> }));
vi.mock("@/components/auth/auth-context", () => ({ useOrenAuth: () => auth.current }));
vi.mock("next/navigation", () => ({ usePathname: () => "/app", useRouter: () => ({ push() {}, refresh() {} }) }));
vi.mock("@/components/brand/oren-logo", () => ({ OrenLogo: () => null }));
// The calendar body waits for hydration and market data; the sign-in gate does not.
vi.mock("@/components/calendar/use-market-calendar", () => ({
  useHydrated: () => false,
  useMarketCalendar: () => ({ isLoading: true, retry() {} }),
  useMarketHours: () => ({ isLoading: false, failed: false }),
  useMarketDayRecap: () => ({ isLoading: false, failed: false }),
}));

const { PortfolioDashboard } = await import("@/components/portfolio/portfolio-dashboard");
const { AccountMenu } = await import("@/components/shell/account-menu");
const { VaultDashboard } = await import("@/components/vault/vault-dashboard");
const { TradingCalendar } = await import("@/components/calendar/trading-calendar");

const reload = vi.fn();

beforeEach(() => {
  reload.mockReset();
  vi.stubGlobal("location", { ...window.location, reload });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function restoring(override: Partial<OrenAuth> = {}) {
  auth.current = { configured: true, ready: false, authenticated: false, busy: false, wallets: [], open: vi.fn(), ...override };
  return auth.current;
}

const failures: Array<[string, Partial<OrenAuth>]> = [
  ["failed while restoring", { ready: false, restoreError: "auth.restoreSlow" }],
  ["failed after Privy reported ready", { ready: true, restoreError: "auth.restoreSlow" }],
  ["timed out", { ready: false, restoreTimedOut: true }],
];

describe("the portfolio", () => {
  it("waits quietly while the account restores", () => {
    restoring();
    renderWithProviders(<PortfolioDashboard />);
    expect(screen.getAllByText(/Restoring your account/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it.each(failures)("offers Reload and Sign in when the restore %s", async (_name, override) => {
    const user = userEvent.setup();
    const current = restoring(override);
    renderWithProviders(<PortfolioDashboard />);
    expect(screen.getByText(en.auth.restoreSlow)).toBeInTheDocument();
    expect(screen.queryByText(/Restoring your account/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: en.auth.reload }));
    expect(reload).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: en.portfolio.signIn }));
    expect(current.open).toHaveBeenCalledTimes(1);
  });
});

describe.each([
  ["the account menu", () => <AccountMenu />, /Loading account/],
  ["the vault", () => <VaultDashboard />, /Restoring your account/],
  ["the trading calendar", () => <TradingCalendar />, /Restoring your account/],
])("%s", (_name, page, waitingCopy) => {
  it("waits while the account restores", () => {
    restoring();
    renderWithProviders(page());
    expect(screen.getAllByText(waitingCopy).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: en.auth.reload })).not.toBeInTheDocument();
  });

  it("offers Reload and Sign in when the restore failed", async () => {
    const user = userEvent.setup();
    const current = restoring({ restoreError: "auth.restoreSlow" });
    renderWithProviders(page());
    expect(screen.queryByText(/Restoring your account|Loading account/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: en.auth.reload }));
    expect(reload).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(current.open).toHaveBeenCalledTimes(1);
  });
});

describe("the account menu while restoring", () => {
  it("shows no buttons", () => {
    restoring();
    renderWithProviders(<AccountMenu />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "./support/render";

const agent = vi.hoisted(() => ({ setPanelOpen: vi.fn(), pathname: "/app", renderLink: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => agent.pathname }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("next/link", () => ({ default: ({ children, href, ...props }: { children: ReactNode; href: string }) => <a href={href} {...props}>{children}</a> }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/components/auth/auth-context", () => ({ useOrenAuth: () => ({ depositOpen: false }) }));
vi.mock("@/store/agent-store", () => ({
  useAgentStore: <T,>(select: (state: object) => T) => select({ panelOpen: true, hydrated: true, expanded: false, setPanelOpen: agent.setPanelOpen, initialize: async () => {} }),
}));
vi.mock("@/store/wallet-store", () => ({ useWalletStore: <T,>(select: (state: object) => T) => select({}) }));
// The navigation link is a motion-wrapped Next link; a plain link that reports the click is enough here.
vi.mock("@/components/shell/navigation-link", () => ({
  NavigationLink: ({ href, label, onNavigate }: { href: string; label: string; onNavigate: () => void }) => {
    agent.renderLink(href);
    return (
      <a href={href} onClick={(event) => { event.preventDefault(); onNavigate(); }}>{label}</a>
    );
  },
}));
for (const path of ["@/components/brand/oren-logo", "@/components/theme/theme-menu", "@/components/trading/pending-approval-notice", "@/components/shell/account-menu", "@/components/shell/app-search", "@/components/wrapped/wrapped-button", "@/components/shell/copilot-resize-handle"]) {
  vi.doMock(path, () => ({
    OrenLogo: () => null, ThemeMenu: () => null, PendingApprovalNotice: () => null, AccountMenu: () => null, AppSearch: () => null, WrappedButton: () => null,
    CopilotResizeHandle: () => null, MAX_COPILOT_WIDTH: 560, MIN_COPILOT_WIDTH: 304,
  }));
}

const { AppShell } = await import("@/components/shell/app-shell");

let desktop = false;
const hidePopover = vi.fn();

beforeEach(() => {
  agent.pathname = "/app";
  agent.setPanelOpen.mockReset();
  hidePopover.mockReset();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: desktop, media: query, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  HTMLElement.prototype.hidePopover = hidePopover;
});
afterEach(() => vi.unstubAllGlobals());

/** The mobile menu is the popover navigation inside the header. */
function mobileMenu() {
  const menus = screen.getAllByRole("navigation", { name: "Navigation", hidden: true });
  return within(menus.find((menu) => menu.closest("[popover]"))!);
}

describe("app shell navigation", () => {
  it("keeps unchanged navigation links idle when opening an agent", () => {
    agent.pathname = "/app/agents";
    const view = renderWithProviders(<AppShell>Roster</AppShell>);
    expect(agent.renderLink).toHaveBeenCalledWith("/app/markets");
    agent.renderLink.mockClear();
    agent.pathname = "/app/agents/11111111-1111-4111-8111-111111111111";
    view.rerender(<AppShell>Agent</AppShell>);
    expect(screen.getByText("Agent")).toBeInTheDocument();
    expect(agent.renderLink).not.toHaveBeenCalledWith("/app/markets");
    agent.pathname = "/app/markets";
    view.rerender(<AppShell>Market view</AppShell>);
    expect(agent.renderLink).toHaveBeenCalledWith("/app/markets");
  });

  it("closes the copilot on mobile so every destination is visible", async () => {
    desktop = false;
    renderWithProviders(<AppShell>{null}</AppShell>);
    const menu = mobileMenu();
    for (const name of ["Markets", "Explore", "Settings"]) await userEvent.click(menu.getByRole("link", { name, hidden: true }));
    expect(agent.setPanelOpen.mock.calls).toEqual([[false], [false], [false]]);
    expect(hidePopover).toHaveBeenCalledTimes(3);
    expect(menu.queryByRole("link", { name: /activity/i, hidden: true })).toBeNull();
  });

  it("keeps the docked copilot open on desktop", async () => {
    desktop = true;
    renderWithProviders(<AppShell>{null}</AppShell>);
    await userEvent.click(mobileMenu().getByRole("link", { name: "Markets", hidden: true }));
    expect(agent.setPanelOpen).not.toHaveBeenCalled();
    expect(hidePopover).toHaveBeenCalledTimes(1);
  });
});

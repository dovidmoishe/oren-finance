// @vitest-environment jsdom
import { render, renderHook, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { StartupRecovery } from "@/components/startup-recovery";
import en from "@/i18n/messages/en.json";
import { renderWithProviders } from "./support/render";

// The wallet context carries only the adapter's types: loading its runtime
// would pull wallet discovery into startup.
vi.mock("@solana/wallet-adapter-react", () => {
  throw new Error("the wallet-adapter runtime must not load");
});
const { WalletContext, useWallet } = await import("@/components/auth/wallet-context");

describe("startup recovery", () => {
  it("is server-rendered with a native reload link that works before JavaScript", () => {
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><StartupRecovery /></NextIntlClientProvider>,
    );
    const page = document.createElement("div");
    page.innerHTML = html;
    const link = page.querySelector("a");
    expect(link?.getAttribute("href")).toBe("");
    expect(link?.textContent).toBe(en.auth.reload);
    // Hidden at first; a CSS animation reveals it if hydration never happens.
    expect(page.firstElementChild?.className).toContain("animate-[startup-recovery_0s_15s_forwards]");
  });

  it("disappears once the page hydrates", () => {
    renderWithProviders(<StartupRecovery />);
    expect(screen.queryByRole("link", { name: en.auth.reload })).not.toBeInTheDocument();
  });
});

describe("wallet context", () => {
  it("shares the session's wallet without loading the wallet-adapter runtime", () => {
    const session = { connected: true, publicKey: "owned-wallet" } as unknown as NonNullable<React.ContextType<typeof WalletContext>>;
    const { result } = renderHook(() => useWallet(), {
      wrapper: ({ children }) => <WalletContext.Provider value={session}>{children}</WalletContext.Provider>,
    });
    expect(result.current).toBe(session);
  });

  it("refuses to be read outside AppProviders", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    function Probe() {
      useWallet();
      return null;
    }
    expect(() => render(<Probe />)).toThrow(/outside AppProviders/);
  });
});

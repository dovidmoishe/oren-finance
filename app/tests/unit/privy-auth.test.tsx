// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { useContext } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

/** Sign-in configuration handed to Privy, captured from the provider. */
const privy = vi.hoisted(() => ({ config: undefined as Record<string, unknown> | undefined, theme: "light" }));

vi.mock("@privy-io/react-auth", () => ({
  PrivyProvider({ config, children }: { config: Record<string, unknown>; children: React.ReactNode }) {
    privy.config = config;
    return children;
  },
}));
vi.mock("@privy-io/react-auth/solana", () => ({ toSolanaWalletConnectors: (options: unknown) => ({ options }) }));
// Restoring a session must not open a browser RPC connection.
vi.mock("@solana/kit", () => {
  throw new Error("Browser RPC must not be initialized");
});
vi.mock("@/components/auth/privy-session", () => ({ PrivySession: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/theme/theme", () => ({
  useResolvedTheme: () => privy.theme,
  useThemePrimaryColor: () => (privy.theme === "dark" ? "#ededea" : "#171717"),
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Privy sign-in configuration", () => {
  it.each([
    ["light", undefined],
    ["dark", "https://rpc.example.invalid/private-key-must-not-be-used"],
  ])("offers wallet and email sign-in in the %s theme without browser RPC", async (theme, rpcOverride) => {
    privy.theme = theme;
    if (rpcOverride) vi.stubEnv("NEXT_PUBLIC_SOLANA_RPC_URL", rpcOverride);
    const { PrivyAuth } = await import("@/components/auth/privy-auth");
    const { WalletContext } = await import("@/components/auth/wallet-context");
    render(
      <WalletContext.Provider value={{} as React.ContextType<typeof WalletContext>}>
        <PrivyAuth appId="offline-app" onSession={() => {}} />
      </WalletContext.Provider>,
    );
    const config = privy.config as {
      loginMethods: string[];
      appearance: { theme: string; accentColor: string; walletList: string[] };
      solana?: unknown;
      externalWallets: { solana: { connectors: { options: { shouldAutoConnect: boolean } } }; disableAllExternalWallets?: boolean; walletConnect: { enabled: boolean } };
      embeddedWallets: { solana: { createOnLogin: string } };
    };
    expect(config.loginMethods).toEqual(["wallet", "email"]);
    expect(config.appearance.theme).toBe(theme);
    expect(config.appearance.accentColor).toBe(theme === "dark" ? "#ededea" : "#171717");
    // Solana-only sign-in lists installed Solana wallets and Phantom; EVM entries
    // (Coinbase, Base, MetaMask...) would start their SDKs on every restore.
    expect(config.appearance.walletList).toEqual(["detected_solana_wallets", "phantom"]);
    expect(config.solana).toBeUndefined();
    // Wallets are discovered on demand, without extension prompts or WalletConnect.
    expect(config.externalWallets.solana.connectors.options.shouldAutoConnect).toBe(false);
    expect(config.externalWallets.disableAllExternalWallets).toBeUndefined();
    expect(config.externalWallets.walletConnect.enabled).toBe(false);
    expect(config.embeddedWallets.solana.createOnLogin).toBe("off");
  });
});

describe("MCP connection page", () => {
  it("is wrapped in the app's authentication providers", async () => {
    vi.doMock("@/app/providers", async () => {
      const { AuthContext } = await import("@/components/auth/auth-context");
      const auth = { ready: true, configured: true, open() {} };
      return {
        AppProviders: ({ children }: { children: React.ReactNode }) => (
          <AuthContext.Provider value={auth as React.ContextType<typeof AuthContext>}>{children}</AuthContext.Provider>
        ),
      };
    });
    vi.doMock("@/i18n/personalized-intl", () => ({ PersonalizedIntl: ({ children }: { children: React.ReactNode }) => children }));
    vi.doMock("@/components/chunk-load-recovery", () => ({ ChunkLoadRecovery: () => null }));
    const { default: McpConnectLayout } = await import("@/app/connect/mcp/layout");
    const { AuthContext } = await import("@/components/auth/auth-context");
    function Probe() {
      return <p>{useContext(AuthContext).configured ? "app auth" : "default auth"}</p>;
    }
    render(<McpConnectLayout><Probe /></McpConnectLayout>);
    expect(screen.getByText("app auth")).toBeInTheDocument();
  });
});

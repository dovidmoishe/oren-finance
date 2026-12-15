// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TradingPermission } from "@/services/mcp-trading-status";
import { AgentConnections } from "@/components/settings/agent-connections";
import { renderWithProviders } from "./support/render";

const env = vi.hoisted(() => ({
  origin: "https://api.example.test" as string | undefined,
  auth: {} as Record<string, unknown>,
  permission: undefined as TradingPermission | undefined,
}));

vi.mock("@/services/mcp-api-origin", () => ({ mcpApiOrigin: () => env.origin }));
vi.mock("@/components/auth/auth-context", () => ({ useOrenAuth: () => env.auth }));
vi.mock("@/app/settings/mcp/trade-grant", () => ({
  TradeGrant: ({ connectionUid, onPermissionChange }: { connectionUid?: string; onPermissionChange?: (permission: TradingPermission | undefined) => void }) => {
    useEffect(() => onPermissionChange?.(env.permission), [onPermissionChange]);
    return <section data-connection={connectionUid} data-uid={connectionUid} id="chat-trading">Chat trading permission</section>;
  },
}));

const row = { grantId: "grant/a", clientId: "untrusted-client-id", wallet: "wallet", scopes: "oren.trade.execute", createdAt: "2026-11-05T12:00:00Z" };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  env.origin = "https://api.example.test";
  env.auth = {
    ready: true,
    authenticated: true,
    configured: true,
    address: "wallet",
    email: "test@example.test",
    getAccessToken: async () => "test-token",
    open: vi.fn(),
  };
  env.permission = undefined;
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

describe("AgentConnections", () => {
  it("shows loading, never the empty state, until the list arrives", async () => {
    let resolve!: (response: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((done) => { resolve = done; }));
    renderWithProviders(<AgentConnections />);
    expect(await screen.findByText("Loading connections…")).toBeInTheDocument();
    expect(screen.queryByText("Connect your first agent")).not.toBeInTheDocument();
    resolve(json([]));
    expect(await screen.findByText("Connect your first agent")).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.example.test/oauth/connections");
    expect(init.headers.Authorization).toBe("Bearer test-token");
  });

  it("waits for the account before showing sign-in", () => {
    env.auth = { ...env.auth, ready: false };
    renderWithProviders(<AgentConnections />);
    expect(screen.getByText("Loading your account…")).toBeInTheDocument();
    expect(screen.queryByText("Sign in to Oren")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("explains signed-out and missing-API states", () => {
    env.auth = { ...env.auth, authenticated: false };
    const { unmount } = renderWithProviders(<AgentConnections />);
    expect(screen.getByText("Sign in to Oren")).toBeInTheDocument();
    unmount();
    env.auth = { ...env.auth, authenticated: true };
    env.origin = undefined;
    renderWithProviders(<AgentConnections />);
    expect(screen.getByText(/Connections are unavailable/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("offers a retry after a failed load and does not report zero connections", async () => {
    fetchMock.mockResolvedValueOnce(json({ message: "nope" }, 500)).mockResolvedValueOnce(json([row]));
    renderWithProviders(<AgentConnections />);
    expect(await screen.findByText(/Unable to load connections/)).toBeInTheDocument();
    expect(screen.queryByText("Connect your first agent")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("untrusted-client-id")).toBeInTheDocument();
  });

  it("keeps a connection when revoke fails and removes it once revoke succeeds", async () => {
    fetchMock.mockImplementation(async (_url: URL, init: RequestInit) =>
      init.method === "POST" ? json({}, fetchMock.mock.calls.filter(([, i]) => i.method === "POST").length > 1 ? 200 : 500) : json([row]),
    );
    renderWithProviders(<AgentConnections />);
    const revoke = await screen.findByRole("button", { name: "Revoke agent connection 1" });
    fireEvent.click(revoke);
    expect(await screen.findByText(/Unable to revoke/)).toBeInTheDocument();
    expect(screen.getByText("untrusted-client-id")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Revoke agent connection 1" }));
    expect(await screen.findByText(/Connection revoked/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("untrusted-client-id")).not.toBeInTheDocument());
    const [url, init] = fetchMock.mock.calls.at(-1)!;
    expect(String(url)).toBe("https://api.example.test/oauth/connections/grant%2Fa/revoke");
    expect(init.headers.Authorization).toBe("Bearer test-token");
  });

  it("passes a pending connection to the trading permission step", () => {
    fetchMock.mockImplementation(async () => json([]));
    const { container } = renderWithProviders(<AgentConnections connectionUid="pending_42" />);
    expect(container.querySelector('[data-connection="pending_42"]')).not.toBeNull();
  });
});

describe("AgentConnections with chat trading", () => {
  it("lists every app with its own grant details below one limits panel", async () => {
    const connections = ["claude", "cursor", "codex", "claude", "cursor", null].map((clientKind, index) => ({
      clientKind, grantId: `grant-${index}`, clientId: `client-${index}`, wallet: "wallet",
      scopes: "oren.read oren.trade.execute", createdAt: "2026-11-07T12:00:00Z", nativeClient: clientKind === "codex",
    }));
    fetchMock.mockImplementation(async () => json(connections));
    const { container } = renderWithProviders(<AgentConnections connectionUid="pending_42" />);
    expect(await screen.findByText("client-5")).toBeInTheDocument();
    const html = container.innerHTML;
    expect(html.match(/id="chat-trading"/g)).toHaveLength(1);
    expect(html.indexOf('id="chat-trading"')).toBeLessThan(html.indexOf('id="connected-apps-heading"'));
    expect(container.querySelector('[data-uid="pending_42"]')).not.toBeNull();
    for (const kind of ["claude", "cursor", "codex"]) expect(html).toMatch(new RegExp(`/integrations/${kind}.svg`));
    for (let index = 0; index < 6; index++) expect(html).toMatch(new RegExp(`grant-${index}`));
    expect(screen.getByText("Agent connection 6")).toBeInTheDocument();
    expect(screen.getByText(/Oren cannot verify the receiving app/)).toBeInTheDocument();
  });

  it("marks each chat app by the current wallet permission", async () => {
    const now = Date.now();
    const day = 86_400_000;
    const date = (daysAgo: number) => new Date(now - daysAgo * day).toISOString();
    const connections = [
      { grantId: "old", wallet: "wallet", createdAt: date(10), tradeConsentExpiresAt: date(3) },
      { grantId: "expired", wallet: "wallet", createdAt: date(7), tradeConsentExpiresAt: date(0) },
      { grantId: "current", wallet: "wallet", createdAt: date(1), tradeConsentExpiresAt: date(-6) },
      { grantId: "other", wallet: "another-wallet", createdAt: date(1), tradeConsentExpiresAt: date(-6) },
    ].map((connection) => ({ ...connection, clientId: connection.grantId, scopes: "oren.trade.execute", clientKind: "claude" }));
    fetchMock.mockImplementation(async () => json(connections));

    env.permission = { enabled: true, wallet: "wallet", activatedAt: date(8) } as TradingPermission;
    const renewed = renderWithProviders(<AgentConnections />);
    await screen.findByText("Linked to another wallet");
    expect(screen.getAllByText("Reconnect to trade")).toHaveLength(2);
    expect(screen.getByText("Chat trading on")).toBeInTheDocument();
    renewed.unmount();

    env.permission = { enabled: false, reenrollmentRequired: true, wallet: "wallet" } as TradingPermission;
    renderWithProviders(<AgentConnections />);
    expect(await screen.findAllByText("Chat trading paused")).toHaveLength(3);
    expect(screen.queryByText("Chat trading on")).not.toBeInTheDocument();
  });
});

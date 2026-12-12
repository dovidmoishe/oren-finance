// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { McpConnect } from "@/app/connect/mcp/mcp-connect";
import { renderWithProviders } from "./support/render";

const env = vi.hoisted(() => ({ auth: {} as Record<string, unknown> }));

vi.mock("@/services/mcp-api-origin", () => ({ mcpApiOrigin: () => "https://api.example.com" }));
vi.mock("@/components/auth/auth-context", () => ({ useOrenAuth: () => env.auth }));
vi.mock("@/services/mcp-connector", () => ({ mcpConnector: () => undefined, mcpConnectorForKind: () => undefined }));
// The animated logo needs browser observers jsdom lacks; it is decoration here.
vi.mock("@/components/brand/oren-logo", () => ({ OrenLogo: () => null }));
vi.mock("@/services/mcp-enrollment-flow", () => ({ mcpEnrollmentLinks: () => ({ settings: "/app/settings?mcp=resume" }) }));

const READ_PREPARE = "oren.read oren.trade.prepare";
const EXECUTE = "oren.read oren.trade.prepare oren.trade.execute";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

let fetchMock: ReturnType<typeof vi.fn>;

/** Serves the interaction and the wallet's trading permission; any POST is an unexpected submission. */
function serve(scope: string, delegation?: Record<string, unknown>, clientKind = "cursor") {
  fetchMock.mockImplementation(async (url: URL, init: RequestInit = {}) => {
    if (init.method === "POST") throw new Error("Unexpected submission");
    if (String(url).endsWith("/oauth/interaction/interaction"))
      return json({ scope, clientId: "client", clientKind, resource: "oren", callbackUrl: "https://example.com/callback", callbackDestination: "example.com", requiresNativeConsent: false });
    if (String(url).endsWith("/mcp/delegation")) return json(delegation ?? {});
    return json({}, 404);
  });
}

/** The consent button once the connection request has loaded, so "disabled" is about the wallet, not loading. */
async function connectButton() {
  await screen.findByText("example.com");
  return screen.getByRole("button", { name: "Allow connection" });
}

function posts() {
  return fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
}

beforeEach(() => {
  env.auth = { ready: true, configured: true, authenticated: true, address: "wallet", walletKind: "embedded", getAccessToken: async () => "token", open: vi.fn() };
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

describe("MCP connection consent", () => {
  it("explains that an external wallet needs an embedded wallet and never submits", async () => {
    env.auth = { ...env.auth, walletKind: "external" };
    serve(READ_PREPARE);
    renderWithProviders(<McpConnect uid="interaction" />);
    const button = await connectButton();
    expect(screen.getByText(/Agent connections currently require an Oren embedded wallet/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/app/settings?mcp=resume");
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(posts()).toHaveLength(0);
  });

  it("lets an embedded wallet allow read and prepare access", async () => {
    serve(READ_PREPARE);
    renderWithProviders(<McpConnect uid="interaction" />);
    const button = await connectButton();
    await waitFor(() => expect(button).toBeEnabled());
  });

  it("does not check trading limits for an external wallet", async () => {
    env.auth = { ...env.auth, walletKind: "external" };
    serve(EXECUTE);
    renderWithProviders(<McpConnect uid="interaction" />);
    await connectButton();
    expect(screen.queryByText(/Checking your trading limits/)).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/mcp/delegation"))).toBe(false);
  });

  it("links a legacy permission to renewal and cannot authorize execution", async () => {
    serve(EXECUTE, { enabled: false, reenrollmentRequired: true, wallet: "wallet" });
    renderWithProviders(<McpConnect uid="interaction" />);
    expect(await screen.findByText(/Chat trading needs renewal/)).toBeInTheDocument();
    expect(document.querySelector('a[href="/app/settings?mcp=resume#chat-trading"]')).not.toBeNull();
    expect(screen.queryByText(/Chat trading is off/)).not.toBeInTheDocument();
    const button = await connectButton();
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(posts()).toHaveLength(0);
  });

  it.each([
    [{ enabled: false, pendingGrant: { wallet: "wallet" } }, /awaits wallet approval/],
    [{ enabled: false, canEnroll: true }, /Chat trading is off/],
    [{ enabled: false, canEnroll: false }, /Chat trading is unavailable/],
    [{ enabled: true, executionAvailable: false, delegationId: "active", wallet: "wallet" }, /Chat trading is unavailable/],
  ])("blocks execution until chat trading is set up (%o)", async (grant, expected) => {
    serve(EXECUTE, grant);
    renderWithProviders(<McpConnect uid="interaction" />);
    expect(await screen.findByText(expected)).toBeInTheDocument();
    expect(await connectButton()).toBeDisabled();
  });

  it("needs explicit consent for an active permission on this wallet", async () => {
    serve(EXECUTE, { enabled: true, delegationId: "active", wallet: "wallet" });
    renderWithProviders(<McpConnect uid="interaction" />);
    expect(await screen.findByText(/Your trading limits/)).toBeInTheDocument();
    const button = await connectButton();
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /to trade within these limits/ }));
    await waitFor(() => expect(button).toBeEnabled());
  });

  it("refuses a permission that belongs to another wallet", async () => {
    serve(EXECUTE, { enabled: true, delegationId: "active", wallet: "another-wallet" });
    renderWithProviders(<McpConnect uid="interaction" />);
    expect(await screen.findByText(/Unable to verify your chat trading permission/)).toBeInTheDocument();
    expect(await connectButton()).toBeDisabled();
  });

  it("does not list the terminal agent for another app that asks for every permission", async () => {
    serve(`${READ_PREPARE} oren.agent`);
    renderWithProviders(<McpConnect uid="interaction" />);
    await connectButton();
    expect(screen.getByText(/View your portfolio and market data/)).toBeInTheDocument();
    expect(screen.queryByText(/Chat with Oren's agent/)).not.toBeInTheDocument();
  });

  it("lists the agent for the Oren Terminal", async () => {
    serve(`${READ_PREPARE} oren.agent`, undefined, "terminal");
    renderWithProviders(<McpConnect uid="interaction" />);
    expect(await screen.findByText(/Chat with Oren's agent/)).toBeInTheDocument();
  });
});

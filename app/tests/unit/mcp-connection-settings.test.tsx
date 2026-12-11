// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TradeGrant } from "@/app/settings/mcp/trade-grant";
import { renderWithProviders } from "./support/render";

const env = vi.hoisted(() => ({
  auth: {} as Record<string, unknown>,
}));

vi.mock("@/services/mcp-api-origin", () => ({ mcpApiOrigin: () => "https://api.example.com" }));
vi.mock("@/components/auth/auth-context", () => ({ useOrenAuth: () => env.auth }));
vi.mock("@/app/settings/mcp/trade-grant-editor", () => ({ TradeGrantEditor: () => <form data-editor="true" /> }));
vi.mock("@/app/settings/mcp/connection-next-step", () => ({ ConnectionNextStep: () => null }));

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  env.auth = {
    ready: true,
    authenticated: true,
    configured: true,
    address: "wallet",
    email: "test@example.com",
    walletKind: "embedded",
    getAccessToken: async () => "test-token",
    open: vi.fn(),
  };
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

describe("TradeGrant", () => {
  function renderGrant(grant: Record<string, unknown>, connectionUid?: string) {
    fetchMock.mockImplementation(async () => json(grant));
    return renderWithProviders(<TradeGrant connectionUid={connectionUid} />);
  }

  it("offers renewal for a legacy permission without empty limits", async () => {
    const { container } = renderGrant({ enabled: false, reenrollmentRequired: true, delegationId: "old-grant", wallet: "wallet" });
    expect(await screen.findByText("Renewal required")).toBeInTheDocument();
    expect(container.querySelector("summary")).toHaveTextContent("Renew chat trading");
    expect(container.querySelector("details")).not.toHaveAttribute("open");
    expect(container.querySelector("#chat-trading")).not.toBeNull();
    expect(container.textContent).not.toMatch(/Up to \$|Maximum slippage|Expires:|not available for this account/);
    const fetched = fetchMock.mock.calls[0];
    expect(String(fetched[0])).toBe("https://api.example.com/mcp/delegation");
  });

  it("requires the acknowledgement before renewing", async () => {
    renderGrant({ enabled: false, reenrollmentRequired: true, delegationId: "old-grant", wallet: "wallet" });
    const renew = await screen.findByRole("button", { name: "Renew and set limits" });
    expect(renew).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /every wallet signer will be removed/ }));
    expect(renew).toBeEnabled();
  });

  it("refuses a permission that belongs to another wallet", async () => {
    renderGrant({ enabled: false, reenrollmentRequired: true, delegationId: "old-grant", wallet: "other-wallet" });
    expect(await screen.findByRole("alert")).toHaveTextContent(/Unable to load/);
    expect(screen.queryByRole("button", { name: "Renew and set limits" })).not.toBeInTheDocument();
  });

  it("shows the editor only for a pending connection and explains unavailable accounts", async () => {
    const first = renderGrant({ enabled: false, canEnroll: true });
    expect(await screen.findByRole("button", { name: "Turn on chat trading" })).toBeInTheDocument();
    expect(first.container.querySelector("[data-editor]")).toBeNull();
    first.unmount();

    const pending = renderGrant({ enabled: false, canEnroll: true }, "pending_42");
    expect(await screen.findByText((_, element) => element?.getAttribute("data-editor") === "true")).toBeInTheDocument();
    pending.unmount();

    renderGrant({ enabled: false, canEnroll: false });
    expect(await screen.findByText(/not available for this account/)).toBeInTheDocument();
  });
});

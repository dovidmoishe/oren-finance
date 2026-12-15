// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AnchorHTMLAttributes, ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { ConnectionNextStep } from "@/app/settings/mcp/connection-next-step";
import { TradeGrantEditor } from "@/app/settings/mcp/trade-grant-editor";
import { mcpEnrollmentLinks } from "@/services/mcp-enrollment-flow";
import { renderWithProviders } from "./support/render";

const redirect = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("next/link", () => ({ default: ({ children, href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) => <a href={String(href)} {...props}>{children}</a> }));
vi.mock("@/components/settings/agent-connections", () => ({ AgentConnections: () => null }));

describe("MCP enrollment links", () => {
  it("resume the exact pending OAuth interaction after the settings round trip", () => {
    const uid = "pending-connection_42";
    const settings = new URL(mcpEnrollmentLinks(uid).settings, "https://oren.finance");
    const returnLink = mcpEnrollmentLinks(settings.searchParams.get("connection")).connection!;
    expect(settings.pathname).toBe("/app/settings/connections");
    expect(returnLink).toBe(`/connect/mcp?uid=${uid}`);
    expect(new URL(returnLink, settings).origin).toBe(settings.origin);
  });

  it.each([undefined, "", ["a", "b"], "https://evil.example", "//evil.example", "../other", "a?uid=b", "a#fragment", "a".repeat(201)])(
    "never turn %j into an external redirect or ambiguous parameter",
    (uid) => {
      expect(mcpEnrollmentLinks(uid)).toEqual({ settings: "/app/settings/connections", connection: undefined });
    },
  );
});

describe("after the permission is active", () => {
  it("offers to continue a pending connection", () => {
    renderWithProviders(<ConnectionNextStep uid="pending_42" />);
    expect(screen.getByRole("link", { name: "Continue connection" })).toHaveAttribute("href", "/connect/mcp?uid=pending_42");
  });

  it("explains the next step without a pending interaction", () => {
    renderWithProviders(<ConnectionNextStep />);
    expect(screen.getByText(/Return to your agent app/)).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});

describe("trade grant editor", () => {
  const spendLimits = { maxPerTradeUsd: 100000, maxDailyUsd: 999999999.99 };
  const renderEditor = (sellAvailable: boolean, onReview = vi.fn(async () => {})) =>
    renderWithProviders(<TradeGrantEditor sellAvailable={sellAvailable} spendLimits={spendLimits} maxDurationHours={0} untilRevoked busy={false} signerConfigured onReview={onReview} />);

  it.each([true, false])("discloses the allowed sides without a selector (sell available: %s)", (sellAvailable) => {
    renderEditor(sellAvailable);
    expect(screen.queryByText(/Trading permission|Choose which trades/)).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: sellAvailable ? /allow my agent to buy and sell within them/ : /allow my agent to buy within them/ })).not.toBeChecked();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getByText("Until revoked")).toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: "Maximum dollars per trade" })).toHaveAttribute("max", "100000");
    expect(screen.getByRole("spinbutton", { name: "Maximum dollars per rolling 24 hours" })).toHaveAttribute("max", "999999999.99");
    expect(screen.getByText(/Up to \$100,000 each trade/)).toBeInTheDocument();
  });

  it("needs consent before review, then sends the parsed limits", async () => {
    const onReview = vi.fn(async () => {});
    renderEditor(true, onReview);
    const review = screen.getByRole("button", { name: "Review permission" });
    expect(review).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox"));
    expect(review).toBeEnabled();
    await userEvent.click(review);
    expect(onReview).toHaveBeenCalledWith({ perTradeUsd: 25, dailyUsd: 50, maxSlippageBps: 50, durationHours: null, allowSell: true });
  });

  it("asks for consent again after a limit changes", async () => {
    renderEditor(true);
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.type(screen.getByRole("spinbutton", { name: "Maximum dollars per trade" }), "0");
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Review permission" })).toBeDisabled();
  });
});

describe("connection settings routes", () => {
  it.each([["pending_42", "pending_42"], [undefined, undefined], [["a", "b"], undefined], ["//evil.example", undefined]] as const)(
    "keep only a valid pending interaction (%j)",
    async (connection, expected) => {
      const { default: LegacyPage } = await import("@/app/settings/mcp/page");
      const { default: AppPage } = await import("@/app/app/settings/connections/page");
      const searchParams = Promise.resolve({ connection: connection as string | string[] | undefined });
      await LegacyPage({ searchParams });
      expect(redirect).toHaveBeenLastCalledWith(mcpEnrollmentLinks(connection).settings);
      const page = (await AppPage({ searchParams })) as ReactElement<{ connectionUid?: string }>;
      expect(page.props.connectionUid).toBe(expected);
    },
  );
});

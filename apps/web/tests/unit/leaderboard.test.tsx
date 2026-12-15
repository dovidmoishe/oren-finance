// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Leaderboard } from "@/components/social/leaderboard";
import type { LeaderboardResponse, LeaderboardRow } from "@/types";
import { renderWithProviders } from "./support/render";

const mocks = vi.hoisted(() => ({ leaderboard: vi.fn() }));

vi.mock("@/services/social-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/social-service")>()),
  getLeaderboard: mocks.leaderboard,
}));
vi.mock("@/components/auth/wallet-context", () => ({ useWallet: () => ({ signMessage: undefined }) }));

function row(overrides: Partial<LeaderboardRow> = {}): LeaderboardRow {
  return {
    rank: 1,
    slug: "ada",
    displayName: "Ada",
    walletPreview: "Ada…1234",
    totalValueUsd: 1200,
    pnlUsd: 200,
    pnlPct: 20,
    positionCount: 3,
    riskLabel: "moderate" as LeaderboardRow["riskLabel"],
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function response(overrides: Partial<LeaderboardResponse> = {}): LeaderboardResponse {
  return {
    timeframe: "30D",
    rows: [row()],
    stats: { totalPublicTraders: 1, averagePnlPct: 20, topPerformer: row() },
    ...overrides,
  };
}

function metric(label: string) {
  return screen.getByText(label).closest("section") as HTMLElement;
}

describe("Leaderboard", () => {
  beforeEach(() => { mocks.leaderboard.mockReset(); });

  it("shows unknown stats as a dash, not a made-up zero", async () => {
    mocks.leaderboard.mockImplementation(async () => {
      throw new Error("Leaderboard is down");
    });
    renderWithProviders(<Leaderboard />);
    expect((await screen.findAllByText("Leaderboard is down")).length).toBeGreaterThan(0);
    expect(metric("Top Performer")).toHaveTextContent("—");
    expect(metric("Public Traders")).toHaveTextContent("—");
    expect(metric("Average P&L")).toHaveTextContent("—");
    expect(metric("Average P&L")).not.toHaveTextContent("0.00%");
  });

  it("loads the 30-day board, then the timeframe the user picks", async () => {
    mocks.leaderboard.mockResolvedValue(response());
    renderWithProviders(<Leaderboard />);
    await waitFor(() => expect(metric("Average P&L")).toHaveTextContent("+20.00%"));
    expect(mocks.leaderboard).toHaveBeenCalledWith("30D", undefined, expect.any(AbortSignal));

    mocks.leaderboard.mockResolvedValue(response({ timeframe: "7D", stats: { totalPublicTraders: 4, averagePnlPct: -1.5 } }));
    fireEvent.click(screen.getByRole("tab", { name: "7D" }));
    await waitFor(() => expect(metric("Average P&L")).toHaveTextContent("-1.50%"));
    expect(mocks.leaderboard).toHaveBeenLastCalledWith("7D", undefined, expect.any(AbortSignal));
    expect(metric("Public Traders")).toHaveTextContent("4");
  });

  it("retries a failed load", async () => {
    mocks.leaderboard
      .mockImplementationOnce(async () => {
        throw new Error("Try later");
      })
      .mockResolvedValue(response());
    renderWithProviders(<Leaderboard />);
    fireEvent.click(await screen.findByRole("button", { name: /retry|try again/i }));
    await waitFor(() => expect(metric("Average P&L")).toHaveTextContent("+20.00%"));
  });
});

// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PendingApprovalNotice } from "@/components/trading/pending-approval-notice";
import { renderWithProviders } from "./support/render";

const mocks = vi.hoisted(() => ({ getServerApproval: vi.fn(), forgetApproval: vi.fn() }));

vi.mock("@/components/auth/auth-context", () => ({ useOrenAuth: () => ({ address: "wallet", getAccessToken: async () => "jwt" }) }));
vi.mock("@/hooks/use-portfolio-refresh", () => ({ usePortfolioRefresh: () => async () => {} }));
vi.mock("@/services/approval-service", () => ({
  pendingApprovals: () => [],
  getPendingServerApprovals: async () => [{ id: "approval", wallet: "wallet" }],
  getServerApproval: mocks.getServerApproval,
  approveServerTrade: vi.fn(),
  forgetApproval: mocks.forgetApproval,
}));

async function check(kind: string, status: string) {
  mocks.getServerApproval.mockResolvedValue({ id: "approval", kind, status });
  renderWithProviders(<PendingApprovalNotice />);
  fireEvent.click(await screen.findByRole("button", { name: "Check transaction status" }));
}

beforeEach(() => {
  mocks.getServerApproval.mockReset();
  mocks.forgetApproval.mockReset();
});

describe("PendingApprovalNotice", () => {
  it("keeps the recovery ID of a prepared withdrawal that may still be processing", async () => {
    await check("withdrawal", "prepared");
    expect(await screen.findByText(/approval may still be processing/)).toBeInTheDocument();
    expect(mocks.forgetApproval).not.toHaveBeenCalled();
  });

  it("clears the recovery ID of a safely expired withdrawal", async () => {
    await check("withdrawal", "failed");
    await vi.waitFor(() => expect(mocks.forgetApproval).toHaveBeenCalledWith("approval"));
  });

  it("clears an unprocessed trade review, as before", async () => {
    await check("swap", "prepared");
    await vi.waitFor(() => expect(mocks.forgetApproval).toHaveBeenCalledWith("approval"));
  });
});

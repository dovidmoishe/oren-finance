import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TradeApproval } from "@/services/approval-service";

const approvals = vi.hoisted(() => ({
  pendingApprovals: vi.fn(),
  getPendingServerApprovals: vi.fn(),
  getServerApproval: vi.fn(),
  forgetApproval: vi.fn(),
}));
vi.mock("@/services/approval-service", () => approvals);

const { recoverWithdrawal } = await import("@/services/withdrawal-service");

const approval = (status: TradeApproval["status"], wallet = "wallet") =>
  ({ id: "withdrawal", wallet, kind: "withdrawal", status }) as TradeApproval;

beforeEach(() => {
  for (const mock of Object.values(approvals)) mock.mockReset();
  approvals.pendingApprovals.mockReturnValue([]);
  approvals.getPendingServerApprovals.mockResolvedValue([]);
  approvals.getServerApproval.mockRejectedValue(new Error("Status unavailable"));
});

describe("recoverWithdrawal", () => {
  it("finds a lost approve request that is still prepared on the server", async () => {
    approvals.pendingApprovals.mockReturnValue([{ id: "withdrawal", wallet: "wallet" }]);
    approvals.getServerApproval.mockResolvedValue(approval("prepared"));
    expect((await recoverWithdrawal("wallet", "jwt"))?.status).toBe("prepared");
    expect(approvals.forgetApproval).not.toHaveBeenCalled();
  });

  it("clears a failed local approval so the user can send again", async () => {
    approvals.pendingApprovals.mockReturnValue([{ id: "withdrawal", wallet: "wallet" }]);
    approvals.getServerApproval.mockResolvedValue(approval("failed"));
    expect(await recoverWithdrawal("wallet", "jwt")).toBeUndefined();
    expect(approvals.forgetApproval).toHaveBeenCalledWith("withdrawal");
  });

  it("fails rather than allowing another withdrawal when a status read fails", async () => {
    approvals.pendingApprovals.mockReturnValue([{ id: "withdrawal", wallet: "wallet" }]);
    await expect(recoverWithdrawal("wallet", "jwt")).rejects.toThrow(/Status unavailable/);
  });

  it("recovers server-only pending withdrawals without browser storage", async () => {
    approvals.getPendingServerApprovals.mockResolvedValue([approval("signed")]);
    expect((await recoverWithdrawal("wallet", "jwt"))?.status).toBe("signed");
  });

  it("ignores other wallets", async () => {
    approvals.pendingApprovals.mockReturnValue([{ id: "other", wallet: "another-wallet" }]);
    approvals.getServerApproval.mockResolvedValue({ ...approval("submitted", "another-wallet"), id: "other" });
    approvals.getPendingServerApprovals.mockResolvedValue([approval("submitted", "another-wallet")]);
    expect(await recoverWithdrawal("wallet", "jwt")).toBeUndefined();
    expect(approvals.getServerApproval).not.toHaveBeenCalled();
  });
});

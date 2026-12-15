// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TradeApproval } from "@/services/approval-service";
import { renderWithProviders } from "./support/render";

const mocks = vi.hoisted(() => ({
  session: 0,
  token: vi.fn(async () => "jwt" as string | null),
  authorize: vi.fn(async () => "owner-signature"),
  recover: vi.fn(),
  stocks: vi.fn(),
  prepare: vi.fn(),
  approve: vi.fn(),
  status: vi.fn(),
}));

vi.mock("@/components/auth/auth-context", () => ({
  useOrenAuth: () => ({ getAccessToken: mocks.token, authorizeTrade: mocks.authorize }),
}));
vi.mock("@/hooks/use-funding", () => ({ useFunding: () => ({ snapshot: { usdc: "5", sol: "0.1" } }) }));
vi.mock("@/hooks/use-portfolio-refresh", () => ({ usePortfolioRefresh: () => async () => {} }));
vi.mock("@/services/environment", () => ({ financialExecutionEnabled: true }));
vi.mock("@/services/wallet-session", () => ({
  walletSessionIsCurrent: () => {
    const captured = mocks.session;
    return () => captured === mocks.session;
  },
}));
vi.mock("@/services/withdrawal-service", () => ({
  recoverWithdrawal: mocks.recover,
  getWithdrawalStocks: mocks.stocks,
  prepareWithdrawal: mocks.prepare,
  solCost: (value: string) => String(Number(value) / 1e9),
}));
vi.mock("@/services/approval-service", () => ({
  approveServerTrade: mocks.approve,
  getServerApproval: mocks.status,
  forgetApproval: () => {},
}));

const { WithdrawalForm } = await import("@/components/portfolio/withdrawal-modal");

function approval(overrides: Partial<TradeApproval> = {}): TradeApproval {
  return {
    id: "withdrawal",
    wallet: "wallet",
    kind: "withdrawal",
    status: "prepared",
    feeLamports: "5000",
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    details: { asset: "USDC", amount: "1.25", recipient: "recipient", rentLamports: "2039280" },
    ...overrides,
  } as TradeApproval;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => { resolve = yes; });
  return { promise, resolve };
}

beforeEach(() => {
  mocks.session = 0;
  mocks.token.mockImplementation(async () => "jwt");
  mocks.authorize.mockImplementation(async () => "owner-signature");
  mocks.recover.mockResolvedValue(undefined);
  mocks.stocks.mockResolvedValue({ stocks: [], incomplete: false });
  mocks.prepare.mockImplementation(async () => approval());
  mocks.approve.mockImplementation(async () => approval({ status: "submitted" }));
  mocks.status.mockImplementation(async () => approval({ status: "submitted" }));
});

async function fillAndReview(asset?: string) {
  const view = renderWithProviders(<WithdrawalForm wallet="wallet" />);
  const select = await screen.findByLabelText("What to send");
  if (asset) {
    await screen.findByRole("option", { name: "TSLAx" });
    fireEvent.change(select, { target: { value: asset } });
  }
  fireEvent.change(screen.getByPlaceholderText("Solana wallet address"), { target: { value: "recipient" } });
  fireEvent.change(screen.getByPlaceholderText("0.00"), { target: { value: "1.25" } });
  fireEvent.click(screen.getByRole("button", { name: "Review transfer" }));
  await screen.findByRole("button", { name: "Confirm transfer" });
  return view;
}

const confirmCheck = () => fireEvent.click(screen.getByRole("checkbox"));

describe("withdrawal flow", () => {
  it("requires an explicit checked confirmation and never signs while preparing", async () => {
    await fillAndReview();
    expect(mocks.prepare).toHaveBeenCalledTimes(1);
    expect(mocks.prepare.mock.calls[0][0]).toMatchObject({ requestId: expect.any(String), asset: "USDC" });
    expect(mocks.authorize).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Confirm transfer" })).toBeDisabled();
    confirmCheck();
    fireEvent.click(screen.getByRole("button", { name: "Confirm transfer" }));
    await screen.findByRole("button", { name: "Check transfer status" });
    expect(mocks.authorize).toHaveBeenCalledTimes(1);
    expect(mocks.approve).toHaveBeenCalledWith("withdrawal", "jwt", "wallet", "owner-signature");
  });

  it("sends the exact held stock variant and shows its identity in review", async () => {
    mocks.stocks.mockResolvedValue({
      stocks: [
        { mint: "mint-xstocks", assetId: "tsla", ticker: "TSLA", symbol: "TSLAx", name: "Tesla xStock", issuer: "xStocks", balance: "2.5", decimals: 8 },
        { mint: "mint-other", assetId: "tsla", ticker: "TSLA", symbol: "TSLA", name: "Tesla", issuer: "Other issuer", balance: "1.5", decimals: 6 },
      ],
      incomplete: false,
    });
    mocks.prepare.mockImplementation(async () => approval({
      details: { asset: "STOCK", mint: "mint-xstocks", symbol: "TSLAx", issuer: "xStocks", name: "Tesla xStock", amount: "1.25", recipient: "recipient", rentLamports: "0" },
    } as Partial<TradeApproval>));
    await fillAndReview("mint-xstocks");
    expect(mocks.prepare.mock.calls[0][0]).toMatchObject({ asset: "STOCK", mint: "mint-xstocks" });
    expect(screen.getByText("Tesla xStock")).toBeInTheDocument();
    expect(screen.getByText("mint-xstocks")).toBeInTheDocument();
    expect(screen.getByText(/xStocks/)).toBeInTheDocument();
    expect(mocks.authorize).not.toHaveBeenCalled();
  });

  it("keeps a lost submission pending, and status checks never create another transfer", async () => {
    mocks.approve.mockRejectedValue(new Error("Network timeout"));
    await fillAndReview();
    confirmCheck();
    const confirm = screen.getByRole("button", { name: "Confirm transfer" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await screen.findByRole("button", { name: "Check transfer status" });
    expect(mocks.approve).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Confirm transfer" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Check transfer status" }));
    await waitFor(() => expect(mocks.status).toHaveBeenCalled());
    expect(mocks.approve).toHaveBeenCalledTimes(1);
    expect(mocks.prepare).toHaveBeenCalledTimes(1);
  });

  it("recovers a pending withdrawal on open instead of offering a new send", async () => {
    mocks.recover.mockResolvedValue(approval({ status: "signed" }));
    renderWithProviders(<WithdrawalForm wallet="wallet" />);
    await screen.findByRole("button", { name: "Check transfer status" });
    expect(screen.queryByRole("button", { name: "Review transfer" })).not.toBeInTheDocument();
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect(mocks.approve).not.toHaveBeenCalled();
  });

  it("does not reopen a fresh send form for an uncertain prepared withdrawal", async () => {
    mocks.recover.mockResolvedValue(approval({ status: "prepared" }));
    renderWithProviders(<WithdrawalForm wallet="wallet" />);
    await screen.findByRole("button", { name: "Check transfer status" });
    expect(screen.queryByRole("button", { name: "Review transfer" })).not.toBeInTheDocument();
    expect(screen.getByText(/approval may still be processing/)).toBeInTheDocument();
  });

  it("blocks another withdrawal after a failed recovery until a retry verifies the previous state", async () => {
    mocks.recover.mockRejectedValueOnce(new Error("Unavailable"));
    renderWithProviders(<WithdrawalForm wallet="wallet" />);
    const retry = await screen.findByRole("button", { name: "Check pending transfers" });
    expect(screen.getByRole("alert")).toHaveTextContent("Unable to check previous transfers");
    expect(screen.queryByRole("button", { name: "Review transfer" })).not.toBeInTheDocument();
    fireEvent.click(retry);
    await screen.findByRole("button", { name: "Review transfer" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("refuses to submit after the wallet session changes during authorization", async () => {
    const wait = deferred<string>();
    mocks.authorize.mockImplementation(() => wait.promise);
    await fillAndReview();
    confirmCheck();
    fireEvent.click(screen.getByRole("button", { name: "Confirm transfer" }));
    await waitFor(() => expect(mocks.authorize).toHaveBeenCalled());
    mocks.session += 1;
    wait.resolve("old-owner-signature");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mocks.approve).not.toHaveBeenCalled();
  });

  it("retries the existing signed withdrawal without preparing or authorizing another", async () => {
    mocks.recover.mockResolvedValue(approval({ status: "signed" }));
    mocks.status.mockResolvedValue(approval({ status: "signed" }));
    renderWithProviders(<WithdrawalForm wallet="wallet" />);
    fireEvent.click(await screen.findByRole("button", { name: "Retry same submission" }));
    await waitFor(() => expect(mocks.approve).toHaveBeenCalledWith("withdrawal", "jwt", "wallet"));
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect(mocks.authorize).not.toHaveBeenCalled();
  });

  it("never submits after the form closes during authorization", async () => {
    const wait = deferred<string>();
    mocks.authorize.mockImplementation(() => wait.promise);
    const { unmount } = await fillAndReview();
    confirmCheck();
    fireEvent.click(screen.getByRole("button", { name: "Confirm transfer" }));
    await waitFor(() => expect(mocks.authorize).toHaveBeenCalled());
    // Closing the modal unmounts the form.
    unmount();
    wait.resolve("owner-signature");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mocks.approve).not.toHaveBeenCalled();
  });

  it("never asks to authorize an expired withdrawal", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.prepare.mockImplementation(async () => approval({ expiresAt: new Date(Date.now() + 1_500).toISOString() }));
    await fillAndReview();
    confirmCheck();
    expect(screen.queryByText(/expired/i)).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(screen.getByText(/expired/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm transfer" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm transfer" }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mocks.authorize).not.toHaveBeenCalled();
    expect(mocks.approve).not.toHaveBeenCalled();
  });
});

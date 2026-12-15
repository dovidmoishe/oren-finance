// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/services/api-client";
import { invalidateWalletSession } from "@/services/wallet-session";
import type { QuoteResponse } from "@/types";

const mocks = vi.hoisted(() => ({
  getAccessToken: vi.fn<() => Promise<string | null>>(),
  authorizeTrade: vi.fn<(approvalId: string, token: string | null) => Promise<string>>(),
  approveServerTrade: vi.fn(),
  getServerApproval: vi.fn(),
  forgetApproval: vi.fn(),
}));
vi.mock("@/components/auth/auth-context", () => ({
  useOrenAuth: () => ({ address: "wallet", getAccessToken: mocks.getAccessToken, authorizeTrade: mocks.authorizeTrade }),
}));
vi.mock("@/services/approval-service", () => ({
  approveServerTrade: mocks.approveServerTrade,
  getServerApproval: mocks.getServerApproval,
  forgetApproval: mocks.forgetApproval,
}));
vi.mock("@/hooks/use-portfolio-refresh", () => ({ usePortfolioRefresh: () => async () => {} }));

const { useQuoteExecution } = await import("@/hooks/use-quote-execution");

const quote = { id: "quote" } as QuoteResponse;
const submitted = { wallet: "wallet", referenceId: "quote", executionId: "execution", signature: "signature", status: "submitted" };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => { resolve = yes; });
  return { promise, resolve };
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.getAccessToken.mockResolvedValue("jwt");
  mocks.authorizeTrade.mockResolvedValue("request-signature");
  mocks.approveServerTrade.mockResolvedValue(submitted);
  mocks.getServerApproval.mockResolvedValue({ status: "confirmed" });
});

describe("useQuoteExecution", () => {
  it("submits only the reviewed approval and ignores a double click", async () => {
    const pending = deferred<typeof submitted>();
    mocks.approveServerTrade.mockReturnValue(pending.promise);
    const { result } = renderHook(() => useQuoteExecution());

    let first!: Promise<void>;
    act(() => { first = result.current.executeQuote(quote, "approval-id"); });
    await waitFor(() => expect(mocks.approveServerTrade).toHaveBeenCalledTimes(1));
    await act(() => result.current.executeQuote(quote, "approval-id"));
    expect(mocks.approveServerTrade).toHaveBeenCalledTimes(1);
    expect(mocks.approveServerTrade).toHaveBeenCalledWith("approval-id", "jwt", "wallet", "request-signature");

    await act(async () => { pending.resolve(submitted); await first; });
    expect(result.current.flowStatus).toBe("submitted");
    expect(result.current.confirmation).toMatchObject({ signature: "signature", quoteId: "quote" });
  });

  it("does not approve when the user signs out while the token loads", async () => {
    const token = deferred<string>();
    mocks.getAccessToken.mockReturnValue(token.promise);
    const { result } = renderHook(() => useQuoteExecution());
    let action!: Promise<void>;
    act(() => { action = result.current.executeQuote(quote, "approval-id"); });
    invalidateWalletSession();
    await act(async () => { token.resolve("old-jwt"); await action; });
    expect(mocks.approveServerTrade).not.toHaveBeenCalled();
  });

  it("does not approve when the account changes during request authorization", async () => {
    const authorization = deferred<string>();
    mocks.authorizeTrade.mockReturnValue(authorization.promise);
    const { result } = renderHook(() => useQuoteExecution());
    let action!: Promise<void>;
    act(() => { action = result.current.executeQuote(quote, "approval-id"); });
    await waitFor(() => expect(mocks.authorizeTrade).toHaveBeenCalled());
    invalidateWalletSession();
    await act(async () => { authorization.resolve("previous-account-authorization"); await action; });
    expect(mocks.approveServerTrade).not.toHaveBeenCalled();
  });

  it("keeps a lost submission response pending and never retries it", async () => {
    mocks.approveServerTrade.mockRejectedValue(new Error("network timeout"));
    const { result } = renderHook(() => useQuoteExecution());
    await act(() => result.current.executeQuote(quote, "approval-id"));
    expect(result.current.flowStatus).toBe("submitted");
    expect(result.current.error).toMatch(/uncertain/);
    expect(mocks.approveServerTrade).toHaveBeenCalledTimes(1);
  });

  it("shows a definite Privy signing failure instead of an uncertain submission", async () => {
    mocks.approveServerTrade.mockRejectedValue(new ApiError("Privy could not authorize this trade. No transaction was submitted.", 503, { code: "PRIVY_SIGNING_FAILED", submissionState: "not_submitted" }));
    const { result } = renderHook(() => useQuoteExecution());
    await act(() => result.current.executeQuote(quote, "approval-id"));
    expect(result.current.flowStatus).toBe("failed");
    expect(result.current.error).toMatch(/No transaction was submitted/);
    expect(mocks.approveServerTrade).toHaveBeenCalledTimes(1);
  });

  it("treats an unclassified outage as uncertain and does not resubmit", async () => {
    mocks.approveServerTrade.mockRejectedValue(new ApiError("Service unavailable", 503));
    const { result } = renderHook(() => useQuoteExecution());
    await act(() => result.current.executeQuote(quote, "approval-id"));
    expect(result.current.flowStatus).toBe("submitted");
    expect(result.current.error).toMatch(/uncertain/);
    expect(mocks.approveServerTrade).toHaveBeenCalledTimes(1);
  });

  it("does not let a late response fill in the next wallet session", async () => {
    const pending = deferred<typeof submitted>();
    mocks.approveServerTrade.mockReturnValue(pending.promise);
    const { result } = renderHook(() => useQuoteExecution());
    let action!: Promise<void>;
    act(() => { action = result.current.executeQuote(quote, "approval-id"); });
    await waitFor(() => expect(mocks.approveServerTrade).toHaveBeenCalled());
    invalidateWalletSession();
    await act(async () => { pending.resolve({ ...submitted, signature: "old" }); await action; });
    expect(result.current.confirmation).toBeUndefined();
  });

  it("fails without posting when the user refuses request authorization", async () => {
    mocks.authorizeTrade.mockRejectedValue(new Error("Authorization cancelled"));
    const { result } = renderHook(() => useQuoteExecution());
    await act(() => result.current.executeQuote(quote, "approval-id"));
    expect(mocks.approveServerTrade).not.toHaveBeenCalled();
    expect(result.current.flowStatus).toBe("failed");
    expect(result.current.error).toBe("Authorization cancelled");
  });
});

// @vitest-environment jsdom
import { act, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatNumber } from "@/components/ui";
import { ApiError } from "@/services/api-client";
import { priceMovedChangePercent, priceMovedFrom } from "@/services/price-moved";
import type { PriceMovedDetails, QuoteResponse, TradeIntent } from "@/types";
import { renderWithProviders } from "./support/render";

const mocks = vi.hoisted(() => ({
  env: { enabled: true },
  prepareServerApproval: vi.fn(),
  apiRequest: vi.fn(),
}));
vi.mock("@/services/environment", () => ({ get financialExecutionEnabled() { return mocks.env.enabled; } }));
vi.mock("@/components/auth/auth-context", () => ({ useOrenAuth: () => ({ address: "wallet", getAccessToken: async () => "jwt" }) }));
vi.mock("@/services/approval-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/approval-service")>()),
  prepareServerApproval: mocks.prepareServerApproval,
}));
vi.mock("@/services/api-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/api-client")>()),
  apiRequest: mocks.apiRequest,
}));

const { PriceMovedReview } = await import("@/components/trading/price-moved-review");
const { useApprovalReview } = await import("@/hooks/use-approval-review");
const { useExecutionStore, useWalletStore } = await import("@/store");

const future = () => new Date(Date.now() + 30_000).toISOString();
const details = (alternative: Partial<PriceMovedDetails["alternative"] & object> = {}) => ({
  quoteId: "titan-quote",
  reviewed: { provider: "titan:Titan-DART", outputAmount: 4.02, minimumOutputAmount: 3.9999, minOutRaw: "399990000", slippageBps: 50, outputSymbol: "TSLAx" },
  latest: { provider: "titan:Titan-DART", outputAmount: 3.98, minimumOutputAmount: 3.9601, minOutRaw: "396010000", slippageBps: 50, outputSymbol: "TSLAx" },
  alternative: { id: "jup-alt", provider: "jupiter", outputAmount: 3.99, minimumOutputAmount: 3.97005, minOutRaw: "397005000", slippageBps: 50, outputSymbol: "TSLAx", expiresAt: future(), ...alternative },
}) as unknown as PriceMovedDetails;
const priceMovedError = (body: PriceMovedDetails) => new ApiError("The price moved", 409, { statusCode: 409, error: "PRICE_MOVED", priceMoved: body });

beforeEach(() => {
  mocks.env.enabled = true;
  mocks.prepareServerApproval.mockReset();
  mocks.apiRequest.mockReset();
  mocks.apiRequest.mockResolvedValue({ id: "q" });
  useExecutionStore.getState().resetAll();
  useWalletStore.getState().reset();
});

describe("priceMovedFrom", () => {
  it("recognises PRICE_MOVED errors and keeps a valid alternative", () => {
    expect(priceMovedFrom(priceMovedError(details()))?.alternative?.id).toBe("jup-alt");
    expect(priceMovedFrom(new ApiError("nope", 409, { error: "CONFLICT" }))).toBeUndefined();
    expect(priceMovedFrom(new ApiError("bad", 400, { error: "PRICE_MOVED", priceMoved: details() }))).toBeUndefined();
    expect(priceMovedFrom(new Error("network"))).toBeUndefined();
  });

  it("drops an expired alternative instead of offering it", () => {
    const parsed = priceMovedFrom(priceMovedError(details({ expiresAt: new Date(Date.now() - 1).toISOString() })));
    expect(parsed?.quoteId).toBe("titan-quote");
    expect(parsed?.alternative).toBeUndefined();
  });

  it("computes the output change versus the reviewed quote", () => {
    expect(priceMovedChangePercent(details())).toBeCloseTo(((3.99 - 4.02) / 4.02) * 100, 9);
  });
});

describe("PriceMovedReview", () => {
  it("shows old and new terms and the Jupiter alternative with accept and cancel", async () => {
    const onAccept = vi.fn<(quote: QuoteResponse) => void>();
    const onCancel = vi.fn();
    renderWithProviders(<PriceMovedReview details={details()} onAccept={onAccept} onCancel={onCancel} />);
    for (const text of ["You reviewed", "Best route now", "Jupiter alternative", "Nothing was signed"]) {
      expect(screen.getAllByText(new RegExp(text)).length).toBeGreaterThan(0);
    }
    // Reviewed and alternative minimums, each shown once.
    expect(screen.getAllByText(`${formatNumber(3.9999, "en", 6)} TSLAx`)).toHaveLength(1);
    expect(screen.getAllByText(`${formatNumber(3.97005, "en", 6)} TSLAx`)).toHaveLength(1);
    expect(screen.getAllByText("Titan").length).toBe(2);
    expect(screen.getByText("Jupiter")).toBeInTheDocument();
    expect(screen.getByText(/0\.75% less/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Review new quote/i }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onAccept.mock.calls.map(([quote]) => quote.id)).toEqual(["jup-alt"]);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("offers only cancel without an alternative", () => {
    renderWithProviders(<PriceMovedReview details={{ ...details(), alternative: undefined }} onAccept={() => { throw new Error("no"); }} onCancel={() => {}} />);
    expect(screen.getByText(/No alternative route/)).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button")).toHaveTextContent("Cancel");
  });
});

describe("useApprovalReview", () => {
  it("surfaces PRICE_MOVED instead of a retryable error, scoped to the reviewed quote", async () => {
    mocks.prepareServerApproval.mockRejectedValue(priceMovedError(details()));
    const { result, rerender } = renderHook(({ id }) => useApprovalReview("swap", id, true), { initialProps: { id: "titan-quote" } });
    await waitFor(() => expect(result.current.priceMoved?.alternative?.id).toBe("jup-alt"));
    expect(result.current.error).toBeUndefined();
    expect(result.current.approval).toBeUndefined();
    // A different reviewed quote (e.g. the accepted alternative) clears it.
    mocks.prepareServerApproval.mockReturnValue(new Promise(() => {}));
    rerender({ id: "jup-alt" });
    expect(result.current.priceMoved).toBeUndefined();
  });

  it("keeps other prepare failures as ordinary errors", async () => {
    mocks.prepareServerApproval.mockRejectedValue(new ApiError("Simulation failed", 400, { error: "Bad Request" }));
    const { result } = renderHook(() => useApprovalReview("swap", "q", true));
    await waitFor(() => expect(result.current.error).toBe("Simulation failed"));
    expect(result.current.priceMoved).toBeUndefined();
  });

  it("never requests preparation in preview", async () => {
    mocks.env.enabled = false;
    const { result } = renderHook(() => useApprovalReview("swap", "preview-quote", true));
    await act(() => result.current.prepare());
    expect(mocks.prepareServerApproval).not.toHaveBeenCalled();
  });
});

describe("execution store quote refresh", () => {
  const sent = () => mocks.apiRequest.mock.calls.map(([, options]) => (options as { body: TradeIntent & { autoRefresh?: boolean } }).body);

  it("flags automatic refreshes for the background lane but not manual retries", async () => {
    await useExecutionStore.getState().quoteTrade({ side: "buy", ticker: "TSLA", assetId: "tsla", amountUsd: 10 } as TradeIntent);
    await useExecutionStore.getState().refreshQuote();
    await useExecutionStore.getState().refreshQuote({ manual: true });
    expect(sent().map((body) => body.autoRefresh)).toEqual([undefined, true, undefined]);
  });

  it("sends the session wallet when refreshing an agent quote, on both lanes", async () => {
    useWalletStore.getState().setWalletState({ address: "session-wallet" });
    useExecutionStore.getState().seedQuote({
      id: "agent-titan", assetId: "tsla", ticker: "TSLA", side: "buy",
      amountUsd: 100, inputAmount: 100, slippageBps: 50, variant: { mint: "stock" },
    } as unknown as QuoteResponse);
    expect(useExecutionStore.getState().lastQuoteIntent?.wallet).toBe("session-wallet");
    await useExecutionStore.getState().refreshQuote();
    await useExecutionStore.getState().refreshQuote({ manual: true });
    expect(sent()).toHaveLength(2);
    expect(sent().every((body) => body.wallet === "session-wallet")).toBe(true);
    expect(sent().map((body) => body.autoRefresh)).toEqual([true, undefined]);
  });

  it("uses the wallet that is ready at refresh time for a quote seeded before it", async () => {
    useExecutionStore.getState().seedQuote({
      id: "agent-sell", assetId: "tsla", ticker: "TSLA", side: "sell",
      inputAmount: 2, slippageBps: 50, variant: { mint: "stock" },
    } as unknown as QuoteResponse);
    useWalletStore.getState().setWalletState({ address: "ready-wallet" });
    await useExecutionStore.getState().refreshQuote();
    expect(sent()[0]).toMatchObject({ wallet: "ready-wallet", amount: 2, preferredMint: "stock" });
  });
});

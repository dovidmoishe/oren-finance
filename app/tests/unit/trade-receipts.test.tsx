// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatCurrency, formatNumber } from "@/components/ui";
import { formatQuotedRoute, routeVenueLabel } from "@/services/route-label";
import type { BasketExecutionProgress, BasketResponse, LimitOrderProposal, QuoteResponse } from "@/types";
import { useWalletStore } from "@/store/wallet-store";
import { renderWithProviders } from "./support/render";

const activity = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/queries/portfolio", () => ({ usePortfolioActivityQuery: activity }));

const review = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/hooks/use-approval-review", () => ({ useApprovalReview: () => review.current }));
vi.mock("@/services/environment", () => ({ financialExecutionEnabled: true }));
vi.mock("@/components/brand/oren-logo", () => ({ OrenLogo: () => null }));

const { QuoteReviewModal } = await import("@/components/trading/quote-review-modal");
const { LimitOrderReviewModal } = await import("@/components/trading/limit-order-review-modal");
const { BasketReview } = await import("@/components/trading/basket-review");
const { ActivityList } = await import("@/components/portfolio/activity-list");
const { mapActivityItem } = await import("@/services/portfolio-service");

const future = () => new Date(Date.now() + 60_000).toISOString();

function quote(overrides: Partial<QuoteResponse> = {}): QuoteResponse {
  return {
    id: "quote-1", assetId: "tsla", ticker: "TSLA", side: "buy",
    variant: { mint: "mint", symbol: "TSLAx", name: "Tesla", tradable: true },
    inputMint: "usdc", outputMint: "mint", inputSymbol: "USDC", outputSymbol: "TSLAx",
    inputAmount: 25, outputAmount: 0.1, estimatedPriceUsd: 250, amountUsd: 25, priceImpactPercent: 0.1,
    slippageBps: 50, provider: "jupiter", expiresAt: future(), quotedAt: new Date().toISOString(),
    ...overrides,
  } as QuoteResponse;
}

function approvalFor(details: Record<string, unknown>, referenceId = "quote-1") {
  return {
    approval: { id: "approval", status: "prepared", referenceId, wallet: "wallet", feeLamports: "5000", expiresAt: future(), details },
    loading: false, expired: false, secondsLeft: 30, prepare() {},
  };
}

const fee = (bps: number, amountRaw: string) => ({ bps, amountRaw, mint: "USDC" });
const feeText = (bps: number, usdc: number) => `${formatNumber(bps / 100, "en", 2)}% · ${formatCurrency(usdc, "en", 6)} USDC`;

function openQuoteReview(reviewed: QuoteResponse, extra: Partial<Parameters<typeof QuoteReviewModal>[0]> = {}) {
  return renderWithProviders(<QuoteReviewModal open quote={reviewed} status="quoted" onClose={() => {}} onSign={async () => {}} {...extra} />);
}

beforeEach(() => {
  activity.mockReturnValue({ isSuccess: false });
  review.current = { loading: false, expired: false, secondsLeft: 0, prepare() {} };
});

describe("route labels", () => {
  it("names Titan and Jupiter without guessing", () => {
    expect(routeVenueLabel("titan:Titan-DART")).toBe("Titan");
    expect(routeVenueLabel("jupiter")).toBe("Jupiter");
    expect(routeVenueLabel("jupiter-trigger")).toBe("Jupiter");
    expect(routeVenueLabel("jupiter-fallback")).toBe("Jupiter");
    expect(routeVenueLabel(null)).toBeUndefined();
    expect(routeVenueLabel("")).toBeUndefined();
    expect(routeVenueLabel("oren-vault")).toBeUndefined();
    expect(formatQuotedRoute("titan:Titan", "TSLAx")).toBe("Titan · TSLAx");
    expect(formatQuotedRoute("custom-amm", "TSLAx")).toBe("Selected route · TSLAx");
  });

  it("keeps a recorded activity route and omits a missing one", () => {
    const base = { source: "oren" as const, status: "confirmed", createdAt: "2026-11-01T00:00:00.000Z" };
    const titan = mapActivityItem({ ...base, id: "1", type: "stock_purchase", ticker: "TSLA", provider: "titan:Titan-DART" } as Parameters<typeof mapActivityItem>[0]);
    const limit = mapActivityItem({ ...base, id: "2", type: "limit_buy", ticker: "AAPL", provider: "jupiter-trigger" } as Parameters<typeof mapActivityItem>[0]);
    const legacy = mapActivityItem({ ...base, id: "3", type: "stock_sale", ticker: "NVDA", provider: null } as Parameters<typeof mapActivityItem>[0]);
    const wallet = mapActivityItem({ source: "wallet", signature: "sig", status: "confirmed" } as Parameters<typeof mapActivityItem>[0]);
    expect(titan).toMatchObject({ route: "Titan", type: "trade" });
    expect(limit).toMatchObject({ route: "Jupiter", type: "trade" });
    expect(legacy.route).toBeUndefined();
    expect(wallet.route).toBeUndefined();
    expect(JSON.stringify(legacy)).not.toMatch(/Jupiter|Titan/);
  });
});

describe("quote review", () => {
  it("shows the Oren USDC fee and its percentage", () => {
    openQuoteReview(quote({ platformFee: fee(50, "50000") }));
    expect(screen.getByText("Oren fee").nextSibling).toHaveTextContent(feeText(50, 0.05));
  });

  it.each([undefined, null, fee(0, "0")])("hides an absent or zero Oren fee (%s)", (platformFee) => {
    openQuoteReview(quote({ platformFee }));
    expect(screen.queryByText("Oren fee")).not.toBeInTheDocument();
  });

  it("shows the server's net minimum, not one worked out from slippage", () => {
    openQuoteReview(quote({ platformFee: fee(50, "1"), minimumOutputAmount: 0.98 }));
    expect(screen.getByText("Minimum received").nextSibling).toHaveTextContent(`${formatNumber(0.98, "en", 6)} TSLAx`);
  });

  it("offers a review only for a matching first confirmed trade with complete history", () => {
    const receipt = { executionId: "first", quoteId: "quote-1", wallet: "wallet", signature: "sig", status: "submitted", trackingStatus: "pending" } as const;
    const trade = { id: "first", type: "trade", signature: "sig", status: "confirmed" };
    const link = () => screen.queryByRole("link", { name: /review oren/i });
    useWalletStore.setState({ address: receipt.wallet });
    try {
      activity.mockReturnValue({ isSuccess: true, data: [trade, { type: "transfer" }] });
      for (const status of ["submitted", "failed"] as const) {
        const view = openQuoteReview(quote(), { status, confirmation: receipt });
        expect(link()).toBeNull();
        view.unmount();
      }
      const first = openQuoteReview(quote(), { status: "confirmed", confirmation: receipt });
      expect(link()).toHaveAttribute("href", "https://fairscale.xyz/business/orenfinance?tab=reviews");
      expect(link()).toHaveAttribute("rel", "noopener noreferrer");
      first.unmount();
      for (const data of [
        [{ ...trade, signature: "different" }],
        [trade, { ...trade, id: "earlier" }],
        [trade, ...Array.from({ length: 49 }, () => ({ type: "lock" }))],
      ]) {
        activity.mockReturnValue({ isSuccess: true, data });
        const view = openQuoteReview(quote(), { status: "confirmed", confirmation: receipt });
        expect(link()).toBeNull();
        view.unmount();
      }
    } finally {
      useWalletStore.getState().reset();
    }
  });

  it("names the prepared route on the receipt, never the raw provider id", () => {
    const reviewed = quote({ provider: "jupiter" });
    review.current = approvalFor({ quote: quote({ provider: "titan:Titan-DART" }) });
    openQuoteReview(reviewed, {
      status: "confirmed",
      confirmation: { executionId: "exec-1", quoteId: reviewed.id, wallet: "wallet", signature: "signature-1", status: "submitted", trackingStatus: "pending" },
    });
    expect(screen.getByText(/Routed through Titan/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/titan:|jupiter/);
  });

  it("stays quiet about the route when none was recorded", () => {
    const blank = quote({ provider: "" });
    openQuoteReview(blank, {
      status: "confirmed",
      confirmation: { executionId: "exec-2", quoteId: blank.id, wallet: "wallet", signature: "signature-2", status: "submitted", trackingStatus: "pending" },
    });
    expect(document.body.textContent).not.toMatch(/Routed through|Titan|Jupiter/);
  });
});

describe("limit order review", () => {
  it("names Jupiter on the receipt", () => {
    const proposal = {
      id: "proposal-1", side: "buy", assetId: "aapl", ticker: "AAPL",
      variant: { mint: "mint", symbol: "AAPLx", name: "Apple", tradable: true },
      inputMint: "usdc", outputMint: "mint", inputSymbol: "USDC", outputSymbol: "AAPLx",
      makingAmount: 20, takingAmount: 0.08, makingAmountRaw: "20000000", takingAmountRaw: "80000",
      limitPriceUsd: 250, amountUsd: 20, wouldFillImmediately: false, expiredAt: 1_900_000_000,
      slippageBps: 0, provider: "jupiter-trigger", createdAt: new Date().toISOString(),
    } as unknown as LimitOrderProposal;
    review.current = approvalFor({ proposal }, proposal.id);
    renderWithProviders(<LimitOrderReviewModal open proposal={proposal} status="confirmed" confirmation={{ signature: "sig-limit", orderKey: "order-1" }} onClose={() => {}} onSign={async () => {}} />);
    expect(screen.getByText(/Routed through Jupiter/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/jupiter-trigger/);
  });
});

describe("basket review", () => {
  const basket = { totalAmountUsd: 10, allocations: [{ assetId: "stock", ticker: "STOCK", amountUsd: 10, weightPercent: 100 }] } as unknown as BasketResponse;
  const progress = (platformFee: unknown) => ({ legs: [{ assetId: "stock", status: "awaiting_signature", quote: { platformFee } }] }) as unknown as BasketExecutionProgress;

  it("shows the USDC fee per leg", () => {
    renderWithProviders(<BasketReview basket={basket} progress={progress(fee(50, "50000"))} />);
    expect(screen.getByText("Oren fee").nextSibling).toHaveTextContent(feeText(50, 0.05));
  });

  it.each([undefined, fee(0, "0")])("hides a fee-free leg (%s)", (platformFee) => {
    renderWithProviders(<BasketReview basket={basket} progress={progress(platformFee)} />);
    expect(screen.queryByText("Oren fee")).not.toBeInTheDocument();
  });
});

describe("activity history", () => {
  it("prints a route only when one was stored", () => {
    renderWithProviders(<ActivityList items={[
      { id: "1", type: "trade", ticker: "TSLA", route: "Titan", valueUsd: 25, occurredAt: "2026-11-01T00:00:00.000Z" },
      { id: "2", type: "trade", ticker: "NVDA", valueUsd: 10, occurredAt: "2026-11-01T00:00:00.000Z" },
    ] as Parameters<typeof ActivityList>[0]["items"]} />);
    expect(screen.getByText(/TSLA/)).toBeInTheDocument();
    expect(screen.getByText(/Titan/)).toBeInTheDocument();
    expect(screen.getByText(/NVDA/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Jupiter/);
  });
});

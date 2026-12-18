import { describe, expect, it } from "vitest";
import {
  amountForSide,
  estimateReceive,
  isNoRouteError,
  limitEstimate,
  parsePositive,
  quoteIsLive,
  ticketCta,
  ticketProblem,
  type TicketCtaInput,
} from "@/lib/trade-ticket";
import type { QuoteResponse } from "@/types";

const quote = (output: number, expiresAt = "2026-12-07T12:00:30.000Z") =>
  ({ outputAmount: output, expiresAt }) as unknown as QuoteResponse;

describe("parsePositive", () => {
  it("keeps positive numbers and drops everything else", () => {
    expect(parsePositive("12.5")).toBe(12.5);
    expect(parsePositive("0")).toBeUndefined();
    expect(parsePositive("-1")).toBeUndefined();
    expect(parsePositive("abc")).toBeUndefined();
    expect(parsePositive("Infinity")).toBeUndefined();
  });
});

describe("ticketProblem", () => {
  const base = { tradableRoutes: 2, side: "buy" as const, amount: "100", cashBalance: 500, stockBalance: 3 };

  it("passes a valid order", () => {
    expect(ticketProblem(base)).toBeUndefined();
    expect(ticketProblem({ ...base, side: "sell", amount: "3" })).toBeUndefined();
  });

  it("reports a missing route before anything else", () => {
    expect(ticketProblem({ ...base, tradableRoutes: 0, amount: "" })).toBe("ticket.noRoute");
  });

  it("requires a positive amount", () => {
    expect(ticketProblem({ ...base, amount: "0" })).toBe("ticket.amountPositive");
    expect(ticketProblem({ ...base, amount: "x" })).toBe("ticket.amountPositive");
  });

  it("blocks a buy above known cash but not when cash is unknown", () => {
    expect(ticketProblem({ ...base, amount: "501" })).toBe("ticket.insufficientCash");
    expect(ticketProblem({ ...base, amount: "501", cashBalance: undefined })).toBeUndefined();
  });

  it("blocks a sell above known holdings but not when they are unknown", () => {
    expect(ticketProblem({ ...base, side: "sell", amount: "3.01" })).toBe("ticket.insufficientStock");
    expect(ticketProblem({ ...base, side: "sell", amount: "3.01", stockBalance: undefined })).toBeUndefined();
  });
});

// Catches a Buy/Sell switch that keeps the typed number, turning $25 into 25 shares.
describe("amountForSide", () => {
  it("converts dollars to shares and back at the live price", () => {
    expect(amountForSide({ amount: "25", to: "sell", priceUsd: 180 })).toBe("0.138889");
    expect(amountForSide({ amount: "0.5", to: "buy", priceUsd: 180.017 })).toBe("90.01");
  });

  it("starts empty without a price or a valid amount", () => {
    expect(amountForSide({ amount: "25", to: "sell" })).toBe("");
    expect(amountForSide({ amount: "", to: "sell", priceUsd: 180 })).toBe("");
    expect(amountForSide({ amount: "0.0000001", to: "sell", priceUsd: 180 })).toBe("");
  });
});

describe("estimates", () => {
  it("prefers the matching quote's output", () => {
    expect(estimateReceive({ quote: quote(0.42), priceUsd: 100, side: "buy", amount: "100" })).toBe(0.42);
  });

  it("estimates from the price without a quote", () => {
    expect(estimateReceive({ priceUsd: 50, side: "buy", amount: "100" })).toBe(2);
    expect(estimateReceive({ priceUsd: 50, side: "sell", amount: "3" })).toBe(150);
    expect(estimateReceive({ priceUsd: 50, side: "buy", amount: "bad" })).toBe(0);
  });

  it("leaves the estimate unknown without a price", () => {
    expect(estimateReceive({ side: "buy", amount: "100" })).toBeUndefined();
  });

  it("estimates a limit fill at the limit price", () => {
    expect(limitEstimate({ side: "buy", amount: "100", limitPrice: "25" })).toBe(4);
    expect(limitEstimate({ side: "sell", amount: "2", limitPrice: "25" })).toBe(50);
    expect(limitEstimate({ side: "buy", amount: "100", limitPrice: "" })).toBeUndefined();
  });
});

describe("quote status", () => {
  it("recognises both no-route messages", () => {
    expect(isNoRouteError("No swap routes found")).toBe(true);
    expect(isNoRouteError("No Jupiter routes found")).toBe(true);
    expect(isNoRouteError("no routes")).toBe(true);
    expect(isNoRouteError("Rate limited")).toBe(false);
    expect(isNoRouteError(undefined)).toBe(false);
  });

  it("treats a quote as live until it expires", () => {
    const now = Date.parse("2026-12-07T12:00:00.000Z");
    expect(quoteIsLive(quote(1), now)).toBe(true);
    expect(quoteIsLive(quote(1, "2026-12-07T12:00:00.000Z"), now)).toBe(false);
    expect(quoteIsLive(undefined, now)).toBe(false);
  });
});

describe("ticketCta", () => {
  const ready: TicketCtaInput = {
    executionEnabled: true,
    authReady: true,
    authConfigured: true,
    authenticated: true,
    authHasError: false,
    side: "buy",
    connected: true,
    hasWallet: true,
    orderMode: "market",
    hasActiveQuote: false,
    hasProblem: false,
    limitPriceIsValid: true,
    isLoading: false,
    isRefreshingQuote: false,
    limitBusy: false,
  };

  it("names the trade, asks for a quote, then opens the review once one matches", () => {
    expect(ticketCta(ready)).toEqual({ label: "ticket.buyTicker", busyLabel: undefined, disabled: false, action: "requestQuote" });
    expect(ticketCta({ ...ready, hasActiveQuote: true })).toMatchObject({ label: "ticket.buyTicker", action: "openReview" });
    expect(ticketCta({ ...ready, side: "sell", hasActiveQuote: true })).toMatchObject({ label: "ticket.sellTicker", action: "openReview" });
  });

  it("re-quotes instead of reviewing while a refresh is running", () => {
    expect(ticketCta({ ...ready, hasActiveQuote: true, isRefreshingQuote: true })).toMatchObject({
      label: "ticket.updatingQuote", busyLabel: "ticket.updatingQuote", disabled: true, action: "requestQuote",
    });
  });

  it("proposes a limit order in limit mode, disabled without a valid price", () => {
    expect(ticketCta({ ...ready, orderMode: "limit" })).toMatchObject({ label: "ticket.reviewLimit", action: "proposeLimit", disabled: false });
    expect(ticketCta({ ...ready, orderMode: "limit", limitPriceIsValid: false }).disabled).toBe(true);
    expect(ticketCta({ ...ready, orderMode: "limit", limitBusy: true }).busyLabel).toBe("ticket.buildingLimit");
  });

  it("shows loading while a quote is fetched", () => {
    expect(ticketCta({ ...ready, isLoading: true })).toMatchObject({ busyLabel: "ticket.loadingQuote", disabled: true });
  });

  it("disables on a validation problem only once connected", () => {
    expect(ticketCta({ ...ready, hasProblem: true }).disabled).toBe(true);
    expect(ticketCta({ ...ready, authenticated: false, connected: false, hasWallet: false, hasProblem: true }).disabled).toBe(false);
  });

  it("signs in a signed-out visitor", () => {
    const signedOut = { ...ready, authenticated: false, connected: false, hasWallet: false };
    expect(ticketCta(signedOut)).toMatchObject({ label: "ticket.signInToBuy", action: "signIn", disabled: false });
    expect(ticketCta({ ...signedOut, side: "sell" })).toMatchObject({ label: "ticket.signInToSell", action: "signIn" });
    expect(ticketCta({ ...signedOut, authConfigured: false })).toMatchObject({ label: "ticket.signInUnavailable", disabled: true });
  });

  it("waits for the wallet, and offers a retry when creating it failed", () => {
    const noWallet = { ...ready, connected: false, hasWallet: false };
    expect(ticketCta(noWallet)).toMatchObject({ label: "ticket.preparingWallet", disabled: true, action: "createWallet" });
    expect(ticketCta({ ...noWallet, authHasError: true })).toMatchObject({ label: "ticket.retryWallet", disabled: false, action: "createWallet" });
  });

  it("waits while the session restores and when execution is off", () => {
    expect(ticketCta({ ...ready, authReady: false })).toMatchObject({ label: "ticket.restoring", disabled: true });
    expect(ticketCta({ ...ready, executionEnabled: false }).disabled).toBe(true);
  });
});

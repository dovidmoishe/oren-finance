import { describe, expect, it } from "vitest";
import { USDC_MINT } from "@/lib/constants";
import { quoteMatchesAgentIntent, quoteMatchesTicket, sameAmount, toBaseUnits } from "@/lib/quote-matching";
import type { QuoteResponse } from "@/types";

const STOCK_MINT = "Xs7ZdzSHLU9ftNJsii5fCeJhoRWSC32SQGzGQtePxNu";

function quote(overrides: Partial<QuoteResponse> = {}): QuoteResponse {
  return {
    id: "q1",
    assetId: "aapl",
    ticker: "AAPL",
    side: "buy",
    variant: { mint: STOCK_MINT, symbol: "AAPLx", name: "Apple xStock", decimals: 8, tradable: true },
    inputMint: USDC_MINT,
    outputMint: STOCK_MINT,
    inputSymbol: "USDC",
    outputSymbol: "AAPLx",
    inputAmount: 100,
    outputAmount: 0.5,
    estimatedPriceUsd: 200,
    amountUsd: 100,
    priceImpactPercent: 0.01,
    slippageBps: 50,
    provider: "jupiter",
    expiresAt: "2026-12-07T12:00:30.000Z",
    quotedAt: "2026-12-07T12:00:00.000Z",
    ...overrides,
  };
}

describe("base units", () => {
  it("converts through the decimal string, not float multiplication", () => {
    expect(toBaseUnits(1.5, 6)).toBe(BigInt(1_500_000));
    expect(toBaseUnits(0.1 + 0.2, 6)).toBe(BigInt(300_000));
    expect(toBaseUnits(1.005, 2)).toBe(toBaseUnits(1.005, 2));
  });

  it("refuses amounts it cannot represent", () => {
    expect(toBaseUnits(undefined, 6)).toBeUndefined();
    expect(toBaseUnits(Number.NaN, 6)).toBeUndefined();
    expect(toBaseUnits(-1, 6)).toBeUndefined();
    expect(toBaseUnits(1e22, 6)).toBeUndefined();
    expect(sameAmount(undefined, undefined, 6)).toBe(false);
  });
});

describe("quoteMatchesTicket", () => {
  const ticket = { assetId: "aapl", side: "buy" as const, amount: 100 };

  it("matches the request that produced the quote exactly", () => {
    const intent = { assetId: "aapl", ticker: "AAPL", side: "buy" as const, amountUsd: 100 };
    expect(quoteMatchesTicket(quote({ amountUsd: 99.9999 }), intent, ticket)).toBe(true);
    expect(quoteMatchesTicket(quote(), intent, { ...ticket, amount: 100.000001 })).toBe(false);
  });

  it("falls back to the quote's own amount at USDC precision", () => {
    expect(quoteMatchesTicket(quote(), undefined, ticket)).toBe(true);
    expect(quoteMatchesTicket(quote({ amountUsd: 100.0000004 }), undefined, ticket)).toBe(true);
    expect(quoteMatchesTicket(quote({ amountUsd: 100.01 }), undefined, ticket)).toBe(false);
  });

  it("compares sells in the stock's base units", () => {
    const sell = quote({ side: "sell", inputAmount: 0.12345678, inputMint: STOCK_MINT, outputMint: USDC_MINT });
    expect(quoteMatchesTicket(sell, undefined, { assetId: "aapl", side: "sell", amount: 0.12345678 })).toBe(true);
    expect(quoteMatchesTicket(sell, undefined, { assetId: "aapl", side: "sell", amount: 0.12345679 })).toBe(false);
  });

  it("rejects another stock, side or no quote", () => {
    expect(quoteMatchesTicket(undefined, undefined, ticket)).toBe(false);
    expect(quoteMatchesTicket(quote({ assetId: "msft" }), undefined, ticket)).toBe(false);
    expect(quoteMatchesTicket(quote(), undefined, { ...ticket, side: "sell" })).toBe(false);
  });
});

describe("quoteMatchesAgentIntent", () => {
  const buy = { assetId: "aapl", side: "buy" as const, stockMint: STOCK_MINT, amountUsd: 100, slippageBps: 50 };

  it("accepts the exact trade the agent prepared", () => {
    expect(quoteMatchesAgentIntent(quote(), buy, USDC_MINT)).toBe(true);
  });

  it("rejects a different amount, mint, cash leg or wider slippage", () => {
    expect(quoteMatchesAgentIntent(quote({ amountUsd: 100.01 }), buy, USDC_MINT)).toBe(false);
    expect(quoteMatchesAgentIntent(quote(), { ...buy, amountUsd: undefined }, USDC_MINT)).toBe(false);
    expect(quoteMatchesAgentIntent(quote({ variant: { ...quote().variant, mint: "other" } }), buy, USDC_MINT)).toBe(false);
    expect(quoteMatchesAgentIntent(quote({ inputMint: "other" }), buy, USDC_MINT)).toBe(false);
    expect(quoteMatchesAgentIntent(quote({ slippageBps: 51 }), buy, USDC_MINT)).toBe(false);
  });

  it("checks sells by shares and USDC output", () => {
    const sell = quote({ side: "sell", inputAmount: 2, inputMint: STOCK_MINT, outputMint: USDC_MINT });
    const intent = { assetId: "aapl", side: "sell" as const, amountShares: 2, slippageBps: 50 };
    expect(quoteMatchesAgentIntent(sell, intent, USDC_MINT)).toBe(true);
    expect(quoteMatchesAgentIntent(sell, { ...intent, amountShares: 2.5 }, USDC_MINT)).toBe(false);
    expect(quoteMatchesAgentIntent({ ...sell, outputMint: "other" }, intent, USDC_MINT)).toBe(false);
  });
});

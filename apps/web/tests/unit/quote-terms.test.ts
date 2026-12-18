import { describe, expect, it } from "vitest";
import { formatMinimumReceived, quoteDetailValues } from "@/components/trading/quote-terms";
import type { QuoteResponse } from "@/types";

describe("formatMinimumReceived", () => {
  it("shows the minimum the server enforces", () => {
    expect(formatMinimumReceived({ minimumOutputAmount: 0.49751234, outputSymbol: "AAPLx" }, "en")).toBe("0.497512 AAPLx");
  });

  it("never works the minimum out from the output and slippage", () => {
    // 0.5 at 50 bps would be 0.4975; the server's floor wins.
    expect(formatMinimumReceived({ minimumOutputAmount: 0.4, outputSymbol: "AAPLx" }, "en")).toBe("0.4 AAPLx");
  });

  it("shows unknown when the server sent no minimum", () => {
    expect(formatMinimumReceived({ minimumOutputAmount: undefined, outputSymbol: "AAPLx" }, "en")).toBe("—");
    expect(formatMinimumReceived({ minimumOutputAmount: Number.NaN, outputSymbol: "AAPLx" }, "en")).toBe("—");
  });
});

describe("quoteDetailValues", () => {
  const sell = {
    side: "sell", provider: "titan", variant: { symbol: "AAPLx", decimals: 8 }, outputSymbol: "USDC",
    outputAmount: 248.5, minimumOutputAmount: 247.25, estimatedPriceUsd: 250,
  } as unknown as QuoteResponse;

  // Catches the rate naming the output token, which on a sell read "1 USDC ≈ $250.00".
  it("prices one stock token on a sell", () => {
    expect(quoteDetailValues(sell, "en")).toEqual({
      route: "Titan · AAPLx",
      minimumReceived: "247.25 USDC",
      rate: "1 AAPLx ≈ $250.00",
      networkFee: "—",
    });
  });
});

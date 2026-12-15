import { describe, expect, it } from "vitest";
import { formatMinimumReceived } from "@/components/trading/quote-terms";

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

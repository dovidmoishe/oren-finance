import { describe, expect, it } from "vitest";
import {
  formatCompactCurrency,
  formatCompactNumber,
  formatCurrency,
  formatNumber,
  formatPercent,
  formatRatioPercent,
  formatSignedCurrency,
  formatSignedPercent,
  MISSING_VALUE,
} from "@/components/ui/utils";

describe("money formatters", () => {
  it("never shows an unknown amount as zero", () => {
    for (const missing of [undefined, null, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(formatCurrency(missing, "en")).toBe(MISSING_VALUE);
      expect(formatCompactCurrency(missing, "en")).toBe(MISSING_VALUE);
      expect(formatSignedCurrency(missing, "en")).toBe(MISSING_VALUE);
      expect(formatNumber(missing, "en")).toBe(MISSING_VALUE);
      expect(formatCompactNumber(missing, "en")).toBe(MISSING_VALUE);
      expect(formatPercent(missing, "en")).toBe(MISSING_VALUE);
      expect(formatSignedPercent(missing, "en")).toBe(MISSING_VALUE);
      expect(formatRatioPercent(missing, "en")).toBe(MISSING_VALUE);
    }
    expect(MISSING_VALUE).toBe("—");
  });

  it("still formats a real zero", () => {
    expect(formatCurrency(0, "en")).toBe("$0.00");
    expect(formatSignedCurrency(0, "en")).toBe("$0.00");
    expect(formatPercent(0, "en")).toBe("+0.00%");
  });

  it("follows the locale's grouping and decimal marks", () => {
    expect(formatCurrency(1234.5, "en")).toBe("$1,234.50");
    expect(formatCurrency(1234.5, "de")).toBe("1.234,50\u00a0$");
    expect(formatNumber(1.23456789, "en", 6)).toBe("1.234568");
  });

  it("signs gains and losses", () => {
    expect(formatSignedCurrency(12, "en")).toBe("+$12.00");
    expect(formatSignedCurrency(-3, "en")).toBe("-$3.00");
    expect(formatSignedCurrency(1500, "en", { compact: true })).toBe("+$1.5K");
    expect(formatSignedPercent(12.5, "en")).toBe("+12.5%");
    expect(formatSignedPercent(-1.234, "en", { minimumFractionDigits: 2 })).toBe("-1.23%");
    expect(formatPercent(-2, "en")).toBe("-2.00%");
  });

  it("writes compact values", () => {
    expect(formatCompactCurrency(1_250_000, "en")).toBe("$1.25M");
    expect(formatCompactNumber(1_250_000, "en")).toBe("1.3M");
    expect(formatCompactNumber(2_000_000_000, "en", { long: true })).toBe("2 billion");
    expect(formatRatioPercent(0.125, "en")).toBe("12.5%");
  });
});

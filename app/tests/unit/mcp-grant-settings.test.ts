import { describe, expect, it } from "vitest";
import { grantDurationOptions, parseGrantSettings } from "@/services/mcp-grant-settings";
import { validateMcpSignerConfig } from "@/scripts/validate-mcp-signer-config.mjs";

const draft = { perTradeUsd: "25", dailyUsd: "50", slippagePercent: "0.5", durationHours: "24" };

describe("chat trading grant settings", () => {
  it("turns the displayed percentage into exact basis points", () => {
    expect(parseGrantSettings(draft, false)).toEqual({ perTradeUsd: 25, dailyUsd: 50, maxSlippageBps: 50, durationHours: 24, allowSell: false });
    expect(parseGrantSettings({ ...draft, slippagePercent: "0.29" }, false).maxSlippageBps).toBe(29);
    expect(parseGrantSettings({ ...draft, slippagePercent: "0.01" }, false).maxSlippageBps).toBe(1);
  });

  it("rejects empty, nonfinite, out-of-range and overprecise limits", () => {
    const bad = { perTradeUsd: ["", "0", "25.01", "0.001", "NaN", "Infinity"], dailyUsd: ["24.99", "50.01"], slippagePercent: ["", "0", "0.51", "0.005"], durationHours: ["", "0", "25", "1.5"] };
    for (const [key, values] of Object.entries(bad)) {
      for (const value of values) expect(() => parseGrantSettings({ ...draft, [key]: value }, false), `${key}=${value}`).toThrow();
    }
  });

  it("includes buys and sells when available, without a side selection", () => {
    expect(parseGrantSettings(draft, true).allowSell).toBe(true);
    expect(parseGrantSettings(draft, false).allowSell).toBe(false);
  });

  it("accepts higher owner limits only when the signer advertises them", () => {
    const larger = { ...draft, perTradeUsd: "125.50", dailyUsd: "600" };
    const caps = { maxPerTradeUsd: 100000, maxDailyUsd: 999999999.99 };
    expect(() => parseGrantSettings(larger, true)).toThrow();
    expect(parseGrantSettings(larger, true, 0, true, caps).perTradeUsd).toBe(125.5);
    expect(parseGrantSettings(larger, true, 0, true, caps).dailyUsd).toBe(600);
    expect(() => parseGrantSettings({ ...larger, dailyUsd: "125.49" }, true, 0, true, caps)).toThrow();
    expect(() => parseGrantSettings({ ...larger, perTradeUsd: "100000.01", dailyUsd: "200000" }, true, 0, true, caps)).toThrow();
  });

  it("offers multi-day durations only within the policy limit", () => {
    expect(grantDurationOptions(72)).toEqual([1, 6, 12, 24, 48, 72]);
    expect(grantDurationOptions(23)).toEqual([1, 6, 12]);
    expect(parseGrantSettings({ ...draft, durationHours: "72" }, false, 72).durationHours).toBe(72);
    expect(() => parseGrantSettings({ ...draft, durationHours: "72" }, false, 71)).toThrow();
    expect(() => parseGrantSettings({ ...draft, durationHours: "73" }, false, 100)).toThrow();
  });

  it("sends an explicit null duration in until-revoked mode", () => {
    expect(parseGrantSettings(draft, false, 0, true).durationHours).toBeNull();
    expect(() => parseGrantSettings(draft, false, 0)).toThrow();
  });

  it("requires both trusted signer pins for production builds; previews stay read/review only", () => {
    const env = { NEXT_PUBLIC_DEPLOYMENT_ENV: "production", NEXT_PUBLIC_MCP_SIGNER_QUORUM_ID: "quorum", NEXT_PUBLIC_MCP_SIGNER_POLICY_ID: "policy" };
    validateMcpSignerConfig(env);
    for (const key of ["NEXT_PUBLIC_MCP_SIGNER_QUORUM_ID", "NEXT_PUBLIC_MCP_SIGNER_POLICY_ID"]) {
      expect(() => validateMcpSignerConfig({ ...env, [key]: "" })).toThrow(/Production chat trading requires/);
    }
    validateMcpSignerConfig({ NEXT_PUBLIC_DEPLOYMENT_ENV: "preview" });
  });
});

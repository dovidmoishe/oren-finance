import { describe, expect, it } from "vitest";
import { validateGrantPermission as validate, validateTrustedTradeSigner } from "@/services/mcp-grant-authorization";

type Args = Parameters<typeof validate>;
const trusted = { signerId: "quorum", policyId: "policy" };
const validateGrantPermission = (message: string, wallet: string, appId: string, action: Args[3], expected: unknown) =>
  validate(message, wallet, appId, action, expected as Args[4], trusted);

const wallet = "test-wallet";
const settings = { perTradeUsd: 0.1, dailyUsd: 0.2, maxSlippageBps: 50, allowSell: false, durationHours: 1 as number | null };

function fixture() {
  const now = Date.now();
  const value: Record<string, unknown> & { terms: Record<string, unknown> | null } = {
    version: 1, appId: "app", action: "prepare", wallet, delegationId: "grant", issuedAt: now, validUntil: now + 300_000,
    signerId: "quorum", policyId: "policy",
    terms: { perTradeUsd: "0.100000", dailyUsd: "0.200000", maxSlippageBps: 50, allowSell: false, expiresAt: new Date(now + 3_600_000).toISOString() },
  };
  return { value, message: () => "Oren chat trading permission\n" + JSON.stringify(value) };
}

describe("chat trading permission checks before a wallet signature", () => {
  it("accepts only the selected prepare limits", () => {
    const f = fixture();
    validateGrantPermission(f.message(), wallet, "app", "prepare", settings);
    f.value.terms!.dailyUsd = "50.000000";
    expect(() => validateGrantPermission(f.message(), wallet, "app", "prepare", settings)).toThrow(/limits differ/);
  });

  it("requires an explicit match between dated and until-revoked permission", () => {
    const f = fixture();
    const standing = { ...settings, durationHours: null };
    expect(() => validateGrantPermission(f.message(), wallet, "app", "prepare", standing)).toThrow(/duration differs/);
    f.value.terms!.expiresAt = null;
    validateGrantPermission(f.message(), wallet, "app", "prepare", standing);
    expect(() => validateGrantPermission(f.message(), wallet, "app", "prepare", settings)).toThrow(/duration differs/);
  });

  it.each(["wallet", "appId", "action", "expiry", "duration", "slippage", "sell"])("refuses a changed %s", (field) => {
    const f = fixture();
    const terms = f.value.terms!;
    if (field === "wallet") f.value.wallet = "other";
    if (field === "appId") f.value.appId = "other";
    if (field === "action") f.value.action = "activate";
    if (field === "expiry") f.value.validUntil = Date.now() - 1000;
    if (field === "duration") terms.expiresAt = new Date(Date.now() + 86_400_000).toISOString();
    if (field === "slippage") terms.maxSlippageBps = 100;
    if (field === "sell") terms.allowSell = true;
    expect(() => validateGrantPermission(f.message(), wallet, "app", "prepare", settings)).toThrow();
  });

  it("binds activation to the exact displayed signer, policy, expiry and grant", () => {
    const f = fixture();
    f.value.action = "activate";
    const review = { ...f.value.terms, delegationId: "grant", signerId: "quorum", policyId: "policy", wallet };
    validateGrantPermission(f.message(), wallet, "app", "activate", review);
    f.value.signerId = "other";
    expect(() => validateGrantPermission(f.message(), wallet, "app", "activate", review)).toThrow(/signer/);
  });

  it("does not let a revocation authorize new terms or target another grant", () => {
    const f = fixture();
    f.value.action = "revoke";
    expect(() => validateGrantPermission(f.message(), wallet, "app", "revoke", { delegationId: "grant" })).toThrow();
    f.value.terms = null;
    f.value.signerId = null;
    f.value.policyId = null;
    validateGrantPermission(f.message(), wallet, "app", "revoke", { delegationId: "grant" });
    expect(() => validateGrantPermission(f.message(), wallet, "app", "revoke", { delegationId: "other" })).toThrow();
  });

  it("does not let an API enroll another signer or bypass missing web configuration", () => {
    expect(() => validateTrustedTradeSigner({ signerId: "attacker", policyId: "any-policy" }, trusted)).toThrow();
    expect(() => validateTrustedTradeSigner(trusted, { signerId: "", policyId: "" })).toThrow();
    const f = fixture();
    f.value.policyId = "unreviewed-policy";
    expect(() => validateGrantPermission(f.message(), wallet, "app", "prepare", settings)).toThrow();
  });
});

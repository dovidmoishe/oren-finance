// @vitest-environment node
import { solanaAccountMessage } from "@gloamtrade/sdk/solana";
import { describe, expect, it } from "vitest";
import { atomicToUsdc, usdcToAtomic } from "@/services/private-balance/private-add-service";
import { PRIVATE_ACCOUNT_MESSAGE, privateAccountLinkMessage } from "@/services/private-balance/protocol";
import { retryDropped } from "@/services/private-balance/retry-dropped";
import { loadNextConfig } from "./support/next-config";

describe("private balance fixed texts", () => {
  it("has the wallet sign byte for byte the Gloam SDK account message", () => {
    expect(PRIVATE_ACCOUNT_MESSAGE).toBe(new TextDecoder().decode(solanaAccountMessage(0)));
  });

  it("builds the link statement in the format the API verifies", () => {
    // The API rebuilds this string from its parsed fields and compares exactly,
    // so the field order and the two-minute window are part of the contract.
    expect(privateAccountLinkMessage({ appId: "app", userId: "did:privy:u", wallet: "W", privateAddress: "P", issuedAt: 1_000 })).toBe(
      'Oren private account link\n{"version":1,"appId":"app","userId":"did:privy:u","wallet":"W","privateAddress":"P","accountIndex":0,"issuedAt":1000,"validUntil":121000}',
    );
  });
});

describe("private balance amounts", () => {
  it("converts USDC to base units and back without rounding", () => {
    expect(usdcToAtomic("1")).toBe(BigInt(1_000_000));
    expect(usdcToAtomic(" 0.000001 ")).toBe(BigInt(1));
    expect(usdcToAtomic("12.5")).toBe(BigInt(12_500_000));
    for (const bad of ["", "0", "0.0", "-1", "1e3", "1.0000001", "1,5", "01", "abc"]) expect(usdcToAtomic(bad), bad).toBeUndefined();
    expect(atomicToUsdc("1000000")).toBe("1");
    expect(atomicToUsdc(BigInt(1))).toBe("0.000001");
    expect(atomicToUsdc("12500000")).toBe("12.5");
    expect(atomicToUsdc("0")).toBe("0");
  });
});

describe("dropped sends", () => {
  const txError = (state: string) => Object.assign(new Error(state), { name: "SolanaTxError", state });

  it("builds and sends again a transaction Solana dropped, up to two attempts", async () => {
    let calls = 0;
    expect(await retryDropped(async () => { if (++calls < 2) throw txError("dropped"); return "landed"; })).toBe("landed");
    expect(calls).toBe(2);

    calls = 0;
    await expect(retryDropped(async () => { calls++; throw txError("dropped"); })).rejects.toThrow(/dropped/);
    expect(calls).toBe(2);
  });

  it("retries nothing else", async () => {
    for (const error of [txError("failed"), Object.assign(new Error("relay"), { name: "SolanaRelayError", maybeSent: true }), new Error("too low")]) {
      let calls = 0;
      await expect(retryDropped(async () => { calls++; throw error; })).rejects.toBe(error);
      expect(calls, `${error.name} ${error.message}`).toBe(1);
    }
  });
});

describe("page policy", () => {
  it("allows WebAssembly and the enclave policy host without allowing eval in production", async () => {
    const config = await loadNextConfig({ NODE_ENV: "production" });
    const rules = (await config.headers!()) as Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    const csp = rules.flatMap((rule) => rule.headers).find((header) => header.key === "Content-Security-Policy")!.value;
    const directive = (name: string) => csp.split("; ").find((entry) => entry.startsWith(`${name} `))!.split(" ");
    expect(directive("script-src")).toContain("'wasm-unsafe-eval'");
    expect(directive("script-src")).not.toContain("'unsafe-eval'");
    expect(directive("connect-src")).toContain("https://d3gbdb0egjwcw9.cloudfront.net");
  });
});

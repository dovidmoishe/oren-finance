import { Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { parseSolanaAddress } from "@/lib/solana-address";

describe("parseSolanaAddress", () => {
  it("accepts a real base58 public key, including the system address and an off-curve key", () => {
    const address = Keypair.generate().publicKey.toBase58();
    expect(parseSolanaAddress(`  ${address}  `)).toBe(address);
    expect(parseSolanaAddress("11111111111111111111111111111111")).toBe("11111111111111111111111111111111");
    const offCurve = new PublicKey(Buffer.alloc(32, 2)).toBase58();
    expect(PublicKey.isOnCurve(offCurve)).toBe(false);
    expect(parseSolanaAddress(offCurve)).toBe(offCurve);
  });

  it("rejects empty, non-base58, and the wrong length", () => {
    expect(parseSolanaAddress("")).toBeNull();
    expect(parseSolanaAddress("   ")).toBeNull();
    expect(parseSolanaAddress("not a wallet")).toBeNull();
    expect(parseSolanaAddress("0OIl")).toBeNull();
    expect(parseSolanaAddress("222222222222222222222222222222222222222222222")).toBeNull();
  });
});

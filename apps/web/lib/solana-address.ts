import { PublicKey } from "@solana/web3.js";

/**
 * A Solana address: canonical base58 that decodes to 32 bytes.
 * Off-curve keys are allowed; program addresses are public keys too.
 */
export function parseSolanaAddress(value: string): string | null {
  const address = value.trim();
  if (!address) return null;
  try {
    const key = new PublicKey(address);
    return key.toBase58() === address ? address : null;
  } catch {
    return null;
  }
}

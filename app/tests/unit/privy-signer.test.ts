// @vitest-environment node
import { Keypair, SystemProgram, Transaction, TransactionMessage, VersionedTransaction, type Connection } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { createPrivySigner } from "@/services/privy-signer";
import { invalidateWalletSession } from "@/services/wallet-session";

type SignerInput = Parameters<typeof createPrivySigner>[0];
/** The signer only reads `address` from the wallet and passes it back to Privy. */
const privyWallet = (address: string) => ({ address }) as unknown as NonNullable<SignerInput["wallet"]>;
/** The signer only calls `sendRawTransaction`. */
const connection = (send: (bytes: Uint8Array) => Promise<string>) => ({ sendRawTransaction: send }) as unknown as Connection;

describe("Privy signer compatibility", () => {
  it.each(["legacy", "v0"] as const)("preserves and signs an offline %s transaction", async (version) => {
    const key = Keypair.generate();
    const wallet = privyWallet(key.publicKey.toBase58());
    const instructions = [SystemProgram.transfer({ fromPubkey: key.publicKey, toPubkey: Keypair.generate().publicKey, lamports: 1 })];
    const blockhash = Keypair.generate().publicKey.toBase58();
    const transaction = version === "legacy"
      ? new Transaction({ feePayer: key.publicKey, recentBlockhash: blockhash }).add(...instructions)
      : new VersionedTransaction(new TransactionMessage({ payerKey: key.publicKey, recentBlockhash: blockhash, instructions }).compileToV0Message());
    let submitted: Uint8Array | undefined;
    const signer = createPrivySigner({
      wallet,
      getAddress: () => wallet.address,
      signTransaction: (async (input: { wallet: unknown; transaction: Uint8Array }) => {
        expect(input.wallet).toBe(wallet);
        if (version === "legacy") {
          const decoded = Transaction.from(input.transaction);
          decoded.partialSign(key);
          return { signedTransaction: decoded.serialize() };
        }
        const decoded = VersionedTransaction.deserialize(input.transaction);
        decoded.sign([key]);
        return { signedTransaction: decoded.serialize() };
      }) as unknown as SignerInput["signTransaction"],
      signMessage: (async () => { throw new Error("unexpected message signature"); }) as unknown as SignerInput["signMessage"],
    });
    const signature = await signer.sendTransaction(transaction, connection(async (bytes) => {
      submitted = bytes;
      return "offline-signature";
    }));
    expect(signature).toBe("offline-signature");
    if (version === "legacy") expect(Transaction.from(submitted!).verifySignatures()).toBe(true);
    else expect(VersionedTransaction.deserialize(submitted!).signatures[0].some((byte) => byte !== 0)).toBe(true);
  });

  it("does not broadcast when the wallet changes during a signature", async () => {
    const key = Keypair.generate();
    let broadcasts = 0;
    const signer = createPrivySigner({
      wallet: privyWallet(key.publicKey.toBase58()),
      getAddress: () => key.publicKey.toBase58(),
      signTransaction: (async ({ transaction }: { transaction: Uint8Array }) => {
        invalidateWalletSession();
        return { signedTransaction: transaction };
      }) as unknown as SignerInput["signTransaction"],
      signMessage: (async () => ({ signature: new Uint8Array() })) as unknown as SignerInput["signMessage"],
    });
    const transaction = new VersionedTransaction(new TransactionMessage({ payerKey: key.publicKey, recentBlockhash: key.publicKey.toBase58(), instructions: [] }).compileToV0Message());
    await expect(signer.sendTransaction(transaction, connection(async () => {
      broadcasts++;
      return "sent";
    }))).rejects.toThrow(/wallet changed/);
    expect(broadcasts).toBe(0);
  });

  it("refuses a stale wallet callback before asking for another signature", async () => {
    let signatures = 0;
    const signer = createPrivySigner({
      wallet: privyWallet("old"),
      getAddress: () => "new",
      signTransaction: (async () => { signatures++; return { signedTransaction: new Uint8Array() }; }) as unknown as SignerInput["signTransaction"],
      signMessage: (async () => { signatures++; return { signature: new Uint8Array() }; }) as unknown as SignerInput["signMessage"],
    });
    await expect(signer.signMessage!(new Uint8Array([1]))).rejects.toThrow(/wallet changed/);
    expect(signatures).toBe(0);
  });
});

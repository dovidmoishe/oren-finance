// @vitest-environment node
import { Keypair, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExternalApprovalRequest } from "@/services/approval-service";

const api = vi.hoisted(() => ({ apiRequest: vi.fn() }));
vi.mock("@/services/api-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/api-client")>()),
  apiRequest: api.apiRequest,
}));

const { signExternalApproval } = await import("@/services/external-approval");
const { approveServerTrade } = await import("@/services/approval-service");

function review() {
  const owner = Keypair.generate();
  const transaction = new VersionedTransaction(new TransactionMessage({
    payerKey: owner.publicKey,
    recentBlockhash: Keypair.generate().publicKey.toBase58(),
    instructions: [SystemProgram.transfer({ fromPubkey: owner.publicKey, toPubkey: Keypair.generate().publicKey, lamports: 1 })],
  }).compileToV0Message());
  const request = {
    signingMode: "external", approvalId: "review", wallet: owner.publicKey.toBase58(),
    transaction: Buffer.from(transaction.serialize()).toString("base64"), network: "mainnet",
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  } as ExternalApprovalRequest;
  return { owner, transaction, request };
}

const neverPrompt = async (): Promise<Uint8Array> => { throw new Error("must not prompt"); };

describe("signExternalApproval", () => {
  it("signs the exact reviewed bytes without broadcasting", async () => {
    const { owner, request } = review();
    const prompt = vi.fn(async (bytes: Uint8Array) => {
      expect(Buffer.from(bytes).toString("base64")).toBe(request.transaction);
      const signed = VersionedTransaction.deserialize(bytes);
      signed.sign([owner]);
      return signed.serialize();
    });
    const result = await signExternalApproval(request, "review", request.wallet, () => true, prompt);
    const signed = VersionedTransaction.deserialize(Buffer.from(result.signedTransaction, "base64"));
    expect(signed.signatures[0].some((byte) => byte !== 0)).toBe(true);
    expect(prompt).toHaveBeenCalledTimes(1);
  });

  it("attaches a sign-only connector signature to the original transaction", async () => {
    const { owner, transaction, request } = review();
    transaction.sign([owner]);
    const result = await signExternalApproval(request, "review", request.wallet, () => true, async () => transaction.signatures[0]);
    expect(result.signedTransaction).toBe(Buffer.from(transaction.serialize()).toString("base64"));
  });

  it("passes a wallet rejection through once, without retry or fallback", async () => {
    const { request } = review();
    const prompt = vi.fn(async (): Promise<Uint8Array> => { throw new Error("user rejected"); });
    await expect(signExternalApproval(request, "review", request.wallet, () => true, prompt)).rejects.toThrow(/user rejected/);
    expect(prompt).toHaveBeenCalledTimes(1);
  });

  it("discards the signature when the account changes during the prompt", async () => {
    const { request, transaction, owner } = review();
    let current = true;
    await expect(signExternalApproval(request, "review", request.wallet, () => current, async () => {
      transaction.sign([owner]);
      current = false;
      return transaction.serialize();
    })).rejects.toThrow(/Nothing was submitted/);
  });

  it("never opens the wallet for expired, wrong-wallet, wrong-approval or wrong-network requests", async () => {
    const { request } = review();
    for (const patch of [
      { expiresAt: new Date(0).toISOString() },
      { wallet: Keypair.generate().publicKey.toBase58() },
      { approvalId: "other" },
      { network: "devnet" },
      { expiresAt: "invalid" },
    ]) {
      await expect(signExternalApproval({ ...request, ...patch } as ExternalApprovalRequest, "review", request.wallet, () => true, neverPrompt)).rejects.toThrow(/Review again/);
    }
  });

  it("rejects a wallet that replaces the reviewed recipient, amount or blockhash", async () => {
    const { request } = review();
    const different = review();
    await expect(signExternalApproval(request, "review", request.wallet, () => true, async () => different.transaction.serialize())).rejects.toThrow(/changed the reviewed transaction/);
  });

  it("rejects a different fee payer before prompting", async () => {
    const { request } = review();
    const other = review();
    await expect(signExternalApproval({ ...request, transaction: other.request.transaction }, "review", request.wallet, () => true, neverPrompt)).rejects.toThrow(/selected wallet/);
  });
});

describe("approveServerTrade", () => {
  beforeEach(() => {
    api.apiRequest.mockReset();
    api.apiRequest.mockResolvedValue({});
  });

  const body = (call: number) => (api.apiRequest.mock.calls[call][1] as { body: Record<string, unknown> }).body;

  it("sends wallet-signed bytes apart from a Privy authorization", async () => {
    await approveServerTrade("review", "token", "wallet", { signedTransaction: "signed-by-wallet" });
    expect(body(0)).toEqual({ approved: true, signedTransaction: "signed-by-wallet" });

    await approveServerTrade("review", "token", "wallet", "privy-authorization");
    expect(body(1)).toEqual({ approved: true, authorizationSignature: "privy-authorization" });

    await approveServerTrade("review", "token", "wallet");
    expect(Object.keys(body(2))).toEqual(["approved"]);
  });
});

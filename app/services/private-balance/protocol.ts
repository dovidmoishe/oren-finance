/**
 * Messages between the page and the private balance worker. This file imports
 * nothing, so the page can use the types without pulling the SDK into its bundle.
 */

/** v1 opens one private account per wallet: Gloam's default. */
export const PRIVATE_ACCOUNT_INDEX = 0;

/**
 * The text a wallet signs to open private account 0. Byte for byte the Gloam
 * SDK's `solanaAccountMessage(0)`; a test pins the two together. The signature
 * over it is the account's key, so the page asks a wallet to sign this and
 * nothing else.
 */
export const PRIVATE_ACCOUNT_MESSAGE =
  "Gloam private account on Solana\n\nSign to open your private account. This signature is its key: only sign it on gloam.trade.\n\nVersion: 1\nAccount: 0";

export const PRIVATE_ACCOUNT_LINK_PREFIX = "Oren private account link\n";

/** The statement the private account signs so the API can record which user opened it. Field order is part of the format. */
export function privateAccountLinkMessage(input: {
  appId: string;
  userId: string;
  wallet: string;
  privateAddress: string;
  issuedAt: number;
}): string {
  return PRIVATE_ACCOUNT_LINK_PREFIX + JSON.stringify({
    version: 1,
    appId: input.appId,
    userId: input.userId,
    wallet: input.wallet,
    privateAddress: input.privateAddress,
    accountIndex: PRIVATE_ACCOUNT_INDEX,
    issuedAt: input.issuedAt,
    validUntil: input.issuedAt + 120_000,
  });
}

export type VaultRequest =
  /** Loads the SDK's proof engine ahead of an unlock. Holds no key and touches no account. */
  | { type: "warm" }
  /** `signature` is the wallet's signature over PRIVATE_ACCOUNT_MESSAGE, transferred to the worker. */
  | {
      type: "open";
      signature: Uint8Array;
      wallet: string;
      baseUrl: string;
      /** Write slow calls to the console. Set only when this device opted in. */
      debug?: boolean;
    }
  | { type: "register" }
  | { type: "linkProof"; appId: string; userId: string }
  | { type: "balances" }
  /** Always pays the wallet the account was opened with; the page cannot name another destination. */
  | { type: "cashOut"; amountAtomic: string }
  /** Reads where a sent cash out stands on Solana. Read only. */
  | { type: "txStatus"; signature: string; blockhash?: string }
  | { type: "close" };

export type VaultResults = {
  warm: { warmed: true };
  open: { address: string };
  register: { registered: true };
  linkProof: { message: string; signature: string };
  balances: { usdc: string };
  cashOut: { state: "landed" | "pending"; signature: string; blockhash?: string };
  /** `failed` and `dropped` both mean nothing moved. */
  txStatus: { state: "landed" | "failed" | "dropped" | "pending" };
  close: { closed: true };
};

export type VaultFailure = {
  message: string;
  /**
   * Only set on a cash out. `true`: the relay may have sent it, so check the
   * balance before trying again. `false`: nothing left this device.
   */
  maybeSent?: boolean;
};

export type ToWorker =
  | { id: number; request: VaultRequest }
  | { tokenFor: number; token: string | null };

export type FromWorker =
  | { id: number; ok: true; result: VaultResults[keyof VaultResults] }
  | { id: number; ok: false; error: VaultFailure }
  | { needToken: number };

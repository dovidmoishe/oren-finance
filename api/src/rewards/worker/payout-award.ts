import type { RewardPayoutStatus } from '../payout-states';

/** A claimed award as the payout worker loads it, with its week's approved mints. */
export interface PayoutAward {
  id: string;
  userId: string;
  wallet: string;
  mint: string;
  allowedMints: string[];
  status: RewardPayoutStatus;
  alertedIssue: string | null;
  signedTx: string | null;
  signature: string | null;
  /** Base units the stored attempt sends. */
  rawAmount: string | null;
  expiryHeight: number | null;
  preparedSlot: number | null;
}

/** A signed transfer, stored before it is ever broadcast. */
export interface SignedPayout {
  /** Base64 signed transaction. Never log it. */
  bytes: string;
  signature: string;
  amount: string;
  decimals: number;
  slot: number;
  height: number;
}

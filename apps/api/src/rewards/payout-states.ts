import { defineStateMachine } from '../common/state/transition';
import type { RewardPayoutStatus } from '../database/schema';

export type { RewardPayoutStatus } from '../database/schema';

/**
 * A weekly award's payout. Every non-final state has a way out:
 * - `unclaimed` ends at the claim deadline (claims are refused after it);
 * - `claimed` is signed by the worker;
 * - `signed` is rebroadcast until its blockhash expires, then reconciled;
 * - `unconfirmed` (expired, no finalized receipt yet) keeps being checked and
 *   goes back to `claimed` only through `retry-expired` once the treasury's
 *   complete finalized history proves the transfer never landed;
 * - `failed` (a finalized failure) goes back to `claimed` through `retry-failed`.
 */
export const payoutStates = defineStateMachine<RewardPayoutStatus>(
  'reward payout',
  {
    unclaimed: ['claimed'],
    claimed: ['signed'],
    signed: ['paid', 'failed', 'unconfirmed'],
    unconfirmed: ['paid', 'failed', 'claimed'],
    failed: ['claimed'],
    paid: [],
  },
);

/** States the worker still has to act on. */
export const ACTIVE_PAYOUT_STATES: readonly RewardPayoutStatus[] = [
  'claimed',
  'signed',
  'unconfirmed',
];

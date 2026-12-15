import type { ApprovalRow } from './approval.repository';

/**
 * Called once when an approval reaches `confirmed`, after its row is saved.
 * Provided by a feature module that needs to follow up (for example, reporting
 * a private balance add to Gloam's partner API). Failures are ignored: a
 * follow-up must never change the outcome of a confirmed transaction.
 */
export type ApprovalConfirmedHook = (row: ApprovalRow) => Promise<void>;
export const APPROVAL_CONFIRMED_HOOK = Symbol('APPROVAL_CONFIRMED_HOOK');

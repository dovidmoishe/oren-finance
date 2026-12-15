import { defineStateMachine } from '../common/state/transition';
import type { ExecutionStatus } from '../../types/execution';
import type { LimitOrderStatus } from '../../types/limit-order';

/**
 * Every status the execution module writes, and the moves between them.
 * Repositories change a status only through `transition` with these machines,
 * so a late or duplicate writer can never move a row backwards (for example a
 * confirmed trade back to submitted, or a cancelled order back to open).
 */

/** `executions.status` (Postgres enum `execution_status`). */
export const executionStates = defineStateMachine<ExecutionStatus>(
  'execution',
  {
    preparing: ['awaiting_signature', 'failed'],
    // A limit order or cancel is confirmed directly once its signature is
    // verified on chain; a swap is submitted and confirmed by the fill worker.
    awaiting_signature: ['submitted', 'confirmed', 'failed'],
    submitted: ['confirming', 'confirmed', 'failed'],
    confirming: ['confirmed', 'failed'],
    confirmed: [],
    failed: [],
  },
);

/** `limit_orders.status` (Postgres enum `limit_order_status`). */
export const limitOrderStates = defineStateMachine<LimitOrderStatus>(
  'limit_order',
  {
    awaiting_signature: ['open', 'cancelled', 'expired', 'failed'],
    open: ['filled', 'cancelled', 'expired', 'failed'],
    filled: [],
    cancelled: [],
    expired: [],
    failed: [],
  },
);

export type ApprovalStatus =
  'prepared' | 'signing' | 'signed' | 'submitted' | 'confirmed' | 'failed';

/**
 * `trade_approvals.status` (CHECK `trade_approvals_status_valid`).
 * A failed or expired prepared row is replaced by a fresh review in
 * `ApprovalRepository.create` (new id, new bytes); that is a new approval,
 * not a transition, so `failed` stays final here.
 */
export const approvalStates = defineStateMachine<ApprovalStatus>(
  'trade_approval',
  {
    prepared: ['signing', 'failed'],
    // Sponsored approvals are signed and sent by Privy in one call.
    signing: ['signed', 'submitted', 'failed'],
    signed: ['submitted', 'confirmed', 'failed'],
    submitted: ['confirmed', 'failed'],
    confirmed: [],
    failed: [],
  },
);

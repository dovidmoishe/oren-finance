import { defineStateMachine } from '../common/state/transition';
import type {
  mcpApiTradeGrants,
  mcpBudgetReservations,
  mcpDelegatedExecutions,
  mcpTradeDelegations,
  mcpTradeIntents,
} from '../database/schema';

/**
 * Every delegated-trade status and the moves between them. The database CHECK
 * constraints (migrations 0010, 0011, 0014) hold the same value sets.
 */

export type DelegatedExecutionState =
  (typeof mcpDelegatedExecutions.$inferSelect)['state'];
export type TradeIntentStatus = (typeof mcpTradeIntents.$inferSelect)['status'];
export type BudgetReservationStatus =
  (typeof mcpBudgetReservations.$inferSelect)['status'];
export type TradeDelegationStatus =
  (typeof mcpTradeDelegations.$inferSelect)['status'];
export type ApiTradeGrantStatus =
  (typeof mcpApiTradeGrants.$inferSelect)['status'];

/**
 * challenged: unsigned challenge issued, nothing signed.
 * signing: claimed for one Privy call; bytes may exist only at Privy.
 * signed: signed bytes persisted, not yet sent.
 * pending: the outcome of signing or sending is uncertain; reconcile decides.
 * broadcast: sent (or found) on chain, awaiting confirmation.
 * A landed or failed transaction never moves back to an earlier state.
 */
export const delegatedExecutionStates =
  defineStateMachine<DelegatedExecutionState>('delegated_execution', {
    challenged: ['signing', 'failed'],
    signing: ['signed', 'broadcast', 'pending', 'failed'],
    signed: ['broadcast', 'pending', 'confirmed', 'failed'],
    // pending -> pending records a fresh uncertainty, e.g. a failed rebroadcast.
    pending: ['pending', 'broadcast', 'confirmed', 'failed'],
    broadcast: ['broadcast', 'pending', 'confirmed', 'failed'],
    confirmed: [],
    failed: [],
  });

/** Browser intents stop at executing; the approval row tracks the rest. */
export const tradeIntentStates = defineStateMachine<TradeIntentStatus>(
  'trade_intent',
  {
    prepared: ['executing'],
    executing: ['submitted', 'confirmed', 'failed'],
    submitted: ['confirmed', 'failed'],
    confirmed: [],
    failed: [],
  },
);

/** A reservation counts against the budget until it is consumed or released. */
export const budgetReservationStates =
  defineStateMachine<BudgetReservationStatus>('budget_reservation', {
    reserved: ['consumed', 'released'],
    consumed: [],
    released: [],
  });

export const tradeDelegationStates = defineStateMachine<TradeDelegationStatus>(
  'trade_delegation',
  {
    pending_signer: ['active', 'revoked', 'expired'],
    active: ['revoked', 'expired'],
    revoked: [],
    expired: [],
  },
);

export const apiTradeGrantStates = defineStateMachine<ApiTradeGrantStatus>(
  'api_trade_grant',
  {
    pending: ['active', 'revoked'],
    active: ['revoked'],
    revoked: [],
  },
);

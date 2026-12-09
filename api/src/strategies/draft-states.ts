import { defineStateMachine } from '../common/state/transition';
import type { StrategyDraftStatus } from '../../types/strategy-drafts';

/**
 * A strategy draft's lifecycle. The CHECK constraint in migration 0044 holds
 * the same values. `drafting` always ends: the worker finishes it, or the
 * sweep fails it when its heartbeat stops (a restart) or it waits too long.
 */
export const draftStates = defineStateMachine<StrategyDraftStatus>(
  'strategy_draft',
  {
    drafting: ['gated', 'declined', 'failed'],
    gated: [],
    declined: [],
    failed: [],
  },
);

import { defineStateMachine } from '../common/state/transition';
import type { VersionStatus } from '../../types/strategies';

/**
 * A strategy version's lifecycle. The CHECK constraint in migration 0042 holds
 * the same values. Only draft -> gated (every gate passed, `recordGates`) is
 * written today; the later moves come with user approval and live runs.
 */
export const versionStates = defineStateMachine<VersionStatus>(
  'strategy_version',
  {
    draft: ['gated', 'retired'],
    gated: ['paper', 'approved', 'retired'],
    paper: ['approved', 'retired'],
    approved: ['live', 'retired'],
    live: ['retired'],
    retired: [],
  },
);

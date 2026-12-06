import type { HoldKind, RunHold } from '../../types/strategies';

/**
 * Run holds (machine-trading RFD 0006): a run steps unless something holds
 * it, and its status is derived from its holds, never set directly. Each kind
 * has exactly one way to be lifted, so a user's resume never clears a limit
 * breach or Oren's kill switch.
 */

export type HoldLifter = 'user' | 'operator' | 'system' | 'new_limits';

/** Who may lift each kind of hold. */
export const LIFTED_BY: Record<HoldKind, HoldLifter> = {
  /** Pause, lifted by the user's resume. */
  user: 'user',
  /** Oren's kill switch, lifted by Oren after the incident. */
  kill: 'operator',
  /** Stale prices or quotes, lifted once data is fresh again. */
  feed: 'system',
  /** Market closed or quote unusable, lifted at the next usable session. */
  market: 'system',
  /** A limit breach found by the post-trade audit, lifted only by new limits the user approves. */
  limit: 'new_limits',
};

export class HoldError extends Error {}

export type RunStatus = 'running' | 'held' | 'ended';

export function runStatus(
  holds: RunHold[],
  endedAt: Date | null = null,
): RunStatus {
  if (endedAt) return 'ended';
  return holds.length ? 'held' : 'running';
}

/** Add a hold. A kind already held keeps its first cause and time. */
export function addHold(
  holds: RunHold[],
  kind: HoldKind,
  cause: string,
  at: Date,
): { holds: RunHold[]; changed: boolean } {
  if (!cause.trim()) throw new HoldError('a hold needs a cause');
  if (holds.some((h) => h.kind === kind)) return { holds, changed: false };
  return {
    holds: [...holds, { kind, cause: cause.trim(), since: at.toISOString() }],
    changed: true,
  };
}

/** Lift a hold, refusing a lifter that is not allowed to. */
export function liftHold(
  holds: RunHold[],
  kind: HoldKind,
  by: HoldLifter,
): { holds: RunHold[]; changed: boolean } {
  if (LIFTED_BY[kind] !== by)
    throw new HoldError(
      `a ${kind} hold is lifted by ${describeLifter(LIFTED_BY[kind])}, not ${describeLifter(by)}`,
    );
  const next = holds.filter((h) => h.kind !== kind);
  return { holds: next, changed: next.length !== holds.length };
}

const HOLD_LABEL: Record<HoldKind, string> = {
  user: 'Paused',
  kill: 'Stopped by Oren',
  feed: 'Waiting for fresh prices',
  market: 'Waiting for the market',
  limit: 'Stopped at a limit',
};

/** "Paused: price feed stale since 14:02" style lines, most serious first. */
export function explainHolds(holds: RunHold[]): string[] {
  const order: HoldKind[] = ['kill', 'limit', 'feed', 'market', 'user'];
  return [...holds]
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
    .map((h) => `${HOLD_LABEL[h.kind]}: ${h.cause}`);
}

function describeLifter(by: HoldLifter) {
  return {
    user: 'the user',
    operator: 'Oren',
    system: 'fresh data',
    new_limits: 'new limits the user approves',
  }[by];
}

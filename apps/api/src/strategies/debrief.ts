import {
  DEBRIEF_ACTION_KINDS,
  DEBRIEF_ACTIONS_PER_AGENT,
  type AgentDebrief,
  type DebriefActionKind,
  type DebriefAgent,
} from '../../types/agent-debrief';
import type { Decision, RunHold } from '../../types/strategies';
import { explainStanding } from './explain';
import { explainHolds, runStatus } from './holds';
import { TEMPLATE_MODEL } from './strategy-test-summary';

/** One run as the debrief reads it. */
export type DebriefRunRow = {
  id: string;
  name: string;
  mode: 'paper' | 'live';
  holds: RunHold[];
  endedAt: Date | null;
  createdAt: Date;
  openFindings: number;
  /** The run's latest decision inside the window, changed or not. */
  latestDecision: Pick<Decision, 'targets' | 'checks'> | null;
};

/** One recorded event inside the window. */
export type DebriefEventRow = {
  id: number;
  runId: string;
  at: Date;
  type: string;
  explanation: string;
};

const ACTION_KINDS: ReadonlySet<string> = new Set(DEBRIEF_ACTION_KINDS);
const isAction = (type: string): type is DebriefActionKind =>
  ACTION_KINDS.has(type);

/**
 * The agent part of a debrief, built only from recorded runs and events.
 * A run belongs in it if it was live at some point in the window: started
 * before `until` and not ended before `since`. Every sentence is the run's own
 * recorded explanation; nothing is written here.
 */
export function buildAgentDebrief(
  runs: DebriefRunRow[],
  events: DebriefEventRow[],
  since: Date,
  until: Date,
): AgentDebrief {
  const inWindow = (at: Date) => at >= since && at < until;
  const byRun = new Map<string, DebriefEventRow[]>();
  for (const event of events) {
    if (!inWindow(event.at)) continue;
    const list = byRun.get(event.runId) ?? [];
    list.push(event);
    byRun.set(event.runId, list);
  }

  const agents: DebriefAgent[] = runs
    .filter(
      (run) => run.createdAt < until && !(run.endedAt && run.endedAt < since),
    )
    .map((run) => {
      // Newest first; ids break ties between events recorded in one instant.
      const recorded = (byRun.get(run.id) ?? []).sort(
        (a, b) => b.at.getTime() - a.at.getTime() || b.id - a.id,
      );
      const actions = recorded.flatMap((e) =>
        isAction(e.type) ? [{ ...e, kind: e.type }] : [],
      );
      const status = runStatus(run.holds, run.endedAt);
      return {
        runId: run.id,
        name: run.name,
        mode: run.mode,
        status,
        holdReasons: status === 'held' ? explainHolds(run.holds) : [],
        actions: actions.slice(0, DEBRIEF_ACTIONS_PER_AGENT).map((e) => ({
          at: e.at.toISOString(),
          kind: e.kind,
          text: e.explanation,
        })),
        omitted: Math.max(0, actions.length - DEBRIEF_ACTIONS_PER_AGENT),
        // Most days nothing changes and no decision event is written, so a
        // quiet agent speaks from its latest decision row instead.
        quiet:
          actions.length === 0 && run.latestDecision
            ? explainStanding(run.latestDecision)
            : null,
        openFindings: run.openFindings,
        // The notification worker may add the agent's own note later.
        note: null,
        noteModel: TEMPLATE_MODEL,
      };
    })
    // Agents that did something lead; then the ones waiting on the user.
    .sort(
      (a, b) =>
        Number(b.actions.length > 0) - Number(a.actions.length > 0) ||
        b.openFindings - a.openFindings ||
        a.name.localeCompare(b.name),
    );

  return { since: since.toISOString(), until: until.toISOString(), agents };
}

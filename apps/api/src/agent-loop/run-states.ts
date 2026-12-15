import { defineStateMachine } from '../common/state/transition';

export type AgentRunStatus = 'running' | 'done';

/** An agent run is recorded while it runs and closed once with its result. */
export const agentRunStates = defineStateMachine<AgentRunStatus>('agent_run', {
  running: ['done'],
  done: [],
});

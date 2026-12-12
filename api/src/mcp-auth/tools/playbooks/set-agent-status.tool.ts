import { z } from 'zod';
import { defineMcpTool, jsonResult } from '../mcp-tool';
import {
  PLAYBOOK_WRITE_SCOPE,
  playbookCall,
  readsPlaybooks,
  uuid,
} from './playbook-access';

export const pauseAgentTool = defineMcpTool({
  name: 'pause_agent',
  title: 'Pause or resume an agent',
  description:
    "Pause one of the user's agents (it places no paper orders while paused and keeps its book), or resume one the user paused. Resume lifts only the user's pause: a stop caused by a limit needs new limits through update_agent.",
  inputSchema: z.object({
    agentId: uuid('agentId'),
    action: z.enum(['pause', 'resume']),
  }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  available: readsPlaybooks(PLAYBOOK_WRITE_SCOPE),
  handler: (deps, { agentId, action }, context) =>
    playbookCall('pause_agent', deps, context, async (p, owner) => {
      const run =
        action === 'pause'
          ? await p.runs.hold(agentId, 'user', 'paused by you', owner)
          : await p.runs.lift(agentId, 'user', 'user', owner);
      const after = await p.runs.getRun(run.id, owner);
      return jsonResult({
        agentId,
        status: after.status,
        holdReasons: after.holdReasons,
      });
    }),
});

export const endAgentTool = defineMcpTool({
  name: 'end_agent',
  title: 'End an agent',
  description:
    "End one of the user's agents for good. It stops placing paper orders and cannot be resumed; its history stays readable with get_agent. Confirm with the user first.",
  inputSchema: z.object({ agentId: uuid('agentId') }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  available: readsPlaybooks(PLAYBOOK_WRITE_SCOPE),
  handler: (deps, { agentId }, context) =>
    playbookCall('end_agent', deps, context, async (p, owner) => {
      const run = await p.runs.endRun(agentId, owner);
      return jsonResult({ agentId, endedAt: run.endedAt });
    }),
});

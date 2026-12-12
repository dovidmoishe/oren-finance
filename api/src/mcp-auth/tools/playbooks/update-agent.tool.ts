import { z } from 'zod';
import { describeLimits } from '../../../strategies/limits';
import { AGENT_NAME_MAX } from '../../../strategies/strategy-runs.store';
import { defineMcpTool, jsonResult, textError } from '../mcp-tool';
import { limitsInput } from './create-agent.tool';
import {
  NO_CLAIMS,
  PLAYBOOK_WRITE_SCOPE,
  paramsSchema,
  playbookCall,
  readsPlaybooks,
  uuid,
} from './playbook-access';

export const updateAgentTool = defineMcpTool({
  name: 'update_agent',
  title: 'Change an agent',
  description: `Change one of the user's agents, as the user asked: new params within its playbook's bounds, new limits, or a new name. Pass only what changes; maxDailyLossPct null removes the one-day limit. New limits also lift a stop the old limits caused, and the next check stops it again if they are still broken. Each change is recorded on the agent. Confirm the change with the user first. ${NO_CLAIMS}`,
  inputSchema: z.object({
    agentId: uuid('agentId'),
    params: paramsSchema.optional(),
    limits: limitsInput.optional(),
    name: z.string().trim().max(AGENT_NAME_MAX).optional(),
  }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  available: readsPlaybooks(PLAYBOOK_WRITE_SCOPE),
  handler: (deps, { agentId, params, limits, name }, context) =>
    playbookCall('update_agent', deps, context, async (p, owner) => {
      if (!params && !limits && name === undefined)
        return textError('Pass params, limits or a name to change.');
      // Everything merges onto the locked row and commits together, so one
      // refused part leaves the agent as it was and a concurrent change (such
      // as an applied Watcher finding) is never overwritten.
      await p.runs.changeLocked(agentId, owner, async (_tx, run, write) => {
        let next = run;
        if (params) next = await write.params(next, params);
        if (limits)
          next = await write.limits(next, { ...next.limits, ...limits });
        if (name !== undefined) next = await write.name(next, name);
        return next;
      });
      const after = await p.runs.getRun(agentId, owner);
      return jsonResult({
        agentId,
        name: after.name,
        params: after.params,
        limits: describeLimits(after.limits),
        status: after.status,
        holdReasons: after.holdReasons,
      });
    }),
});

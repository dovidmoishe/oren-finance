import { z } from 'zod';
import { agentRecord } from '../../../strategies/playbook-views';
import { defineMcpTool, jsonResult } from '../mcp-tool';
import {
  NO_CLAIMS,
  PLAYBOOK_READ_SCOPE,
  playbookCall,
  readsPlaybooks,
  uuid,
} from './playbook-access';

const RECENT_EVENTS = 20;
const RECENT_TESTS = 5;

export const getAgentTool = defineMcpTool({
  name: 'get_agent',
  title: 'Check on an agent',
  description: `Check on one agent: status, params, limits, its recent orders, skips and holds, each with the explanation Oren recorded when it happened, the Watcher's open findings (what needs the user's attention, with any change it suggests) and the latest history tests of its playbook. Quote the recorded explanations; do not invent reasons. Read-only. ${NO_CLAIMS}`,
  inputSchema: z.object({ agentId: uuid('agentId') }),
  annotations: { readOnlyHint: true, openWorldHint: false },
  available: readsPlaybooks(PLAYBOOK_READ_SCOPE),
  handler: (deps, { agentId }, context) =>
    playbookCall('get_agent', deps, context, async (p, owner) => {
      const run = await p.runs.getRun(agentId, owner);
      const [events, card, findings, tests] = await Promise.all([
        p.runs.events(agentId, owner, RECENT_EVENTS),
        p.versions.card(run.versionId, owner),
        p.watch.open(agentId),
        p.testRecords.list(owner, run.versionId, RECENT_TESTS),
      ]);
      return jsonResult(agentRecord({ run, card, events, findings, tests }));
    }),
});

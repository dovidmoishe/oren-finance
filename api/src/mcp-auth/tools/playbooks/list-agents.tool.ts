import { z } from 'zod';
import { agentSummary } from '../../../strategies/playbook-views';
import { defineMcpTool, jsonResult } from '../mcp-tool';
import {
  NO_CLAIMS,
  PLAYBOOK_READ_SCOPE,
  playbookCall,
  readsPlaybooks,
} from './playbook-access';

export const listAgentsTool = defineMcpTool({
  name: 'list_agents',
  title: 'List agents',
  description: `List the user's agents: each one runs a playbook on paper. Shows its playbook, stocks, status (running, held or ended) with the reason for any hold, its paper value next to what it started with, findings waiting on the user and the last thing it did with the explanation recorded then. Read-only. ${NO_CLAIMS}`,
  inputSchema: z.object({}),
  annotations: { readOnlyHint: true, openWorldHint: false },
  available: readsPlaybooks(PLAYBOOK_READ_SCOPE),
  handler: (deps, _input, context) =>
    playbookCall('list_agents', deps, context, async (p, owner) =>
      jsonResult({ agents: (await p.runs.listRuns(owner)).map(agentSummary) }),
    ),
});

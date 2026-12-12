import { z } from 'zod';
import { playbookOverview } from '../../../strategies/playbook-views';
import { defineMcpTool, jsonResult } from '../mcp-tool';
import {
  NO_CLAIMS,
  PLAYBOOK_READ_SCOPE,
  playbookCall,
  readsPlaybooks,
} from './playbook-access';

export const listPlaybooksTool = defineMcpTool({
  name: 'list_playbooks',
  title: 'List playbooks',
  description: `List the user's trading playbooks (rule-based strategies) and Oren's built-ins with their versions and status, the agents running them on paper, and recent playbook drafts. Read-only. ${NO_CLAIMS}`,
  inputSchema: z.object({}),
  annotations: { readOnlyHint: true, openWorldHint: false },
  available: readsPlaybooks(PLAYBOOK_READ_SCOPE),
  handler: (deps, _input, context) =>
    playbookCall('list_playbooks', deps, context, async (p, owner) => {
      const [strategies, runs, drafts] = await Promise.all([
        p.versions.listStrategies(owner),
        p.runs.listRuns(owner),
        p.drafts.list(owner),
      ]);
      return jsonResult(playbookOverview(strategies, runs, drafts));
    }),
});

import { z } from 'zod';
import { defineMcpTool, jsonResult } from '../mcp-tool';
import {
  NO_CLAIMS,
  PLAYBOOK_READ_SCOPE,
  playbookCall,
  readsPlaybooks,
  uuid,
} from './playbook-access';

export const getPlaybookTestTool = defineMcpTool({
  name: 'get_playbook_test',
  title: 'Get playbook test',
  description: `Read a history test from test_playbook: its status, window, ending value next to buy-and-hold, costs, worst fall, and each buy and sell with the explanation recorded when it happened. Quote those explanations; do not invent reasons. Read-only. ${NO_CLAIMS}`,
  inputSchema: z.object({ testId: uuid('testId') }),
  annotations: { readOnlyHint: true, openWorldHint: false },
  available: readsPlaybooks(PLAYBOOK_READ_SCOPE),
  handler: (deps, { testId }, context) =>
    playbookCall('get_playbook_test', deps, context, async (p, owner) =>
      jsonResult(await p.tests.get(testId, owner)),
    ),
});

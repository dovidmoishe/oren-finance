import { z } from 'zod';
import { defaultLimits, describeLimits } from '../../../strategies/limits';
import { defineMcpTool, jsonResult } from '../mcp-tool';
import {
  NO_CLAIMS,
  PLAYBOOK_READ_SCOPE,
  playbookCall,
  readsPlaybooks,
  uuid,
} from './playbook-access';

export const getPlaybookTool = defineMcpTool({
  name: 'get_playbook',
  title: 'Get playbook',
  description: `Read one playbook version: its rules card (what it buys and sells and why), the params it accepts with their bounds, the assets it was tested on, its gate report and the default limits an agent would start with. Use the versionId from list_playbooks or a finished draft. Read-only. ${NO_CLAIMS}`,
  inputSchema: z.object({ versionId: uuid('versionId') }),
  annotations: { readOnlyHint: true, openWorldHint: false },
  available: readsPlaybooks(PLAYBOOK_READ_SCOPE),
  handler: (deps, { versionId }, context) =>
    playbookCall('get_playbook', deps, context, async (p, owner) => {
      const view = await p.versions.versionView(versionId, owner);
      const limits = defaultLimits(
        view.defaultAssets.length ? view.defaultAssets : ['QQQ'],
      );
      return jsonResult({
        versionId: view.id,
        version: view.version,
        status: view.status,
        card: view.card,
        paramsSchema: view.paramsSchema,
        defaultAssets: view.defaultAssets,
        gateReport: view.report,
        defaultLimits: limits,
        defaultLimitLines: describeLimits(limits),
      });
    }),
});

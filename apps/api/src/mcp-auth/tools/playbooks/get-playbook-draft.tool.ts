import { z } from 'zod';
import { defineMcpTool, jsonResult } from '../mcp-tool';
import {
  NO_CLAIMS,
  PLAYBOOK_READ_SCOPE,
  playbookCall,
  readsPlaybooks,
  uuid,
} from './playbook-access';

export const getPlaybookDraftTool = defineMcpTool({
  name: 'get_playbook_draft',
  title: 'Get playbook draft',
  description: `Check a playbook draft from create_playbook or revise_playbook: its status and progress, why it was declined or failed, and once ready the versionId of the new playbook. Read-only. ${NO_CLAIMS}`,
  inputSchema: z.object({ draftId: uuid('draftId') }),
  annotations: { readOnlyHint: true, openWorldHint: false },
  available: readsPlaybooks(PLAYBOOK_READ_SCOPE),
  handler: (deps, { draftId }, context) =>
    playbookCall('get_playbook_draft', deps, context, async (p, owner) => {
      const d = await p.drafts.get(draftId, owner);
      return jsonResult({
        draftId: d.id,
        status: d.status,
        thesis: d.thesis,
        assets: d.assets,
        cadence: d.cadence,
        progress: d.progress,
        reason: d.reason,
        versionId: d.versionId,
        revisesVersionId: d.revisesVersionId,
        next: d.versionId
          ? 'Ready. Read the rules with get_playbook, try it on past prices with test_playbook, or start it on paper with create_agent.'
          : 'Still working, or it stopped: see status and reason.',
      });
    }),
});

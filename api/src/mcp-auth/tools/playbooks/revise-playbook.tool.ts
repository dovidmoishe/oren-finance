import { z } from 'zod';
import { draftArtifact } from '../../../strategies/strategy-drafts.service';
import { defineMcpTool, jsonResult } from '../mcp-tool';
import { DRAFT_NEXT } from './create-playbook.tool';
import {
  NO_CLAIMS,
  PLAYBOOK_WRITE_SCOPE,
  playbookCall,
  readsPlaybooks,
  uuid,
} from './playbook-access';

export const revisePlaybookTool = defineMcpTool({
  name: 'revise_playbook',
  title: 'Revise playbook',
  description: `Draft a changed version of one of the user's playbooks, or of a built-in, from its versionId and the change the user asked for, such as "check weekly instead of monthly". Oren rewrites and re-tests it in the background as a new version; the existing version and the agents running it are untouched. Returns a draftId to follow with get_playbook_draft. ${NO_CLAIMS}`,
  inputSchema: z.object({
    versionId: uuid('versionId'),
    change: z.string().trim().min(5).max(2000),
  }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  available: readsPlaybooks(PLAYBOOK_WRITE_SCOPE),
  handler: (deps, input, context) =>
    playbookCall('revise_playbook', deps, context, async (p, owner) => {
      const view = await p.drafts.revise({
        ownerId: owner,
        versionId: input.versionId,
        change: input.change,
      });
      return jsonResult({ ...draftArtifact(view), next: DRAFT_NEXT });
    }),
});

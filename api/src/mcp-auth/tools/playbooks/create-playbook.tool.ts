import { z } from 'zod';
import { draftArtifact } from '../../../strategies/strategy-drafts.service';
import { defineMcpTool, jsonResult } from '../mcp-tool';
import {
  NO_CLAIMS,
  PAPER_ONLY,
  PLAYBOOK_WRITE_SCOPE,
  playbookCall,
  readsPlaybooks,
  ticker,
} from './playbook-access';

export const DRAFT_NEXT = `Oren is writing and testing this playbook in the background, usually for 1 to 3 minutes. Call get_playbook_draft with the draftId to follow it; when it is ready it has a versionId to read with get_playbook and to start with create_agent. Do not describe rules that are not written yet. ${NO_CLAIMS}`;

export const createPlaybookTool = defineMcpTool({
  name: 'create_playbook',
  title: 'Create playbook',
  description: `Draft a new rule-based trading playbook from the user's idea. Oren writes it as code with explicit entry and exit rules, then tests it against its gates (replay, parameter sweep, backtests next to buy-and-hold). Pass the idea in the user's own words as thesis. Pass up to 8 stock tickers as assets when the user names them, or leave assets out and Oren picks liquid stocks that fit. Returns a draftId at once. ${PAPER_ONLY} ${NO_CLAIMS}`,
  inputSchema: z.object({
    thesis: z.string().trim().min(10).max(2000),
    assets: z.array(ticker).min(1).max(8).optional(),
    cadence: z
      .string()
      .trim()
      .max(80)
      .optional()
      .describe('How often it should check, such as "daily" or "monthly".'),
  }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  available: readsPlaybooks(PLAYBOOK_WRITE_SCOPE),
  handler: (deps, input, context) =>
    playbookCall('create_playbook', deps, context, async (p, owner) => {
      const view = await p.drafts.create({
        ownerId: owner,
        thesis: input.thesis,
        assets: input.assets?.map((a) => a.toUpperCase()) ?? null,
        cadence: input.cadence ?? null,
      });
      return jsonResult({ ...draftArtifact(view), next: DRAFT_NEXT });
    }),
});

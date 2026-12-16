import { z } from 'zod';
import { defaultLimits, describeLimits } from '../../../strategies/limits';
import { PROPOSABLE_LIMITS } from '../../../strategies/run-proposal';
import { AGENT_NAME_MAX } from '../../../strategies/strategy-runs.store';
import { defineMcpTool, jsonResult } from '../mcp-tool';
import {
  NO_CLAIMS,
  PAPER_ONLY,
  PLAYBOOK_WRITE_SCOPE,
  paramsSchema,
  playbookCall,
  readsPlaybooks,
  ticker,
  uuid,
} from './playbook-access';

/**
 * Limits a client may set; the rest keep their defaults. Only the one-day loss
 * limit is optional in the document, so only it takes null, meaning none.
 */
export const limitsInput = z
  .object({
    ...(Object.fromEntries(
      PROPOSABLE_LIMITS.map((f) => [f, z.number().finite().optional()]),
    ) as Record<
      (typeof PROPOSABLE_LIMITS)[number],
      z.ZodOptional<z.ZodNumber>
    >),
    maxDailyLossPct: z.number().finite().nullable().optional(),
  })
  .strict();

export const createAgentTool = defineMcpTool({
  name: 'create_agent',
  title: 'Create agent',
  description: `Start an agent that runs one playbook version on paper for the user. Before calling, show the user the playbook's rules (get_playbook), the stocks and the limits, and call only once they agree. Pass up to 20 stock tickers, optional params within the playbook's bounds, optional limits (${PROPOSABLE_LIMITS.join(', ')}; the rest use the defaults) and an optional name. From then on the agent places its own paper orders by the rules and explains each one. ${PAPER_ONLY} ${NO_CLAIMS}`,
  inputSchema: z.object({
    versionId: uuid('versionId'),
    assets: z.array(ticker).min(1).max(20),
    params: paramsSchema.optional(),
    limits: limitsInput.optional(),
    name: z.string().trim().max(AGENT_NAME_MAX).optional(),
  }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  available: readsPlaybooks(PLAYBOOK_WRITE_SCOPE),
  handler: (deps, input, context) =>
    playbookCall('create_agent', deps, context, async (p, owner) => {
      const assets = input.assets.map((a) => a.toUpperCase());
      const run = await p.starter.start(owner, {
        versionId: input.versionId,
        assets,
        params: input.params,
        limits: input.limits && { ...defaultLimits(assets), ...input.limits },
        name: input.name,
      });
      return jsonResult({
        agentId: run.id,
        name: run.name,
        assets: run.assets,
        params: run.params,
        limits: describeLimits(run.limits),
        next: 'The agent is running on paper. Check on it with get_agent.',
      });
    }),
});

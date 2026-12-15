import { BadRequestException, Injectable } from '@nestjs/common';
import type { AgentArtifact } from '../../../../types/agent';
import type { StrategyRunProposal } from '../../../../types/strategy-drafts';
import {
  buildRunProposal,
  InvalidProposalError,
  limitsFromInput,
  paramsFromInput,
  PROPOSABLE_LIMITS,
} from '../../../strategies/run-proposal';
import { StrategyRunStore } from '../../../strategies/strategy-runs.store';
import { StrategyVersionStore } from '../../../strategies/strategy-versions.store';
import type { DripCaller } from '../../../drip/drip-access';
import {
  nullableNumberSchema,
  stringSchema,
  tool,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { required } from '../tool-input';
import { NO_CLAIMS, StrategyToolAccess, UUID } from './strategy-tool-access';

export function restoreProposalArtifact(
  output: unknown,
): AgentArtifact | undefined {
  if (typeof output !== 'object' || output === null) return undefined;
  const data = output as Partial<StrategyRunProposal>;
  return typeof data.runId === 'string' && Array.isArray(data.params)
    ? { type: 'strategy_run_proposal', data: data as StrategyRunProposal } // checked: has a run id and params
    : undefined;
}

/**
 * Proposes new params or limits for a paper run. Changes nothing: the card
 * shows the change and the user applies it with a tap, through the existing
 * `PUT /me/strategy-runs/:id/params|limits`. The proposal is checked here
 * against the version's bounds and the limits schema, so the tap can work.
 */
@Injectable()
export class ProposeRunChangeTool implements AgentTool {
  readonly name = 'proposeRunChange';
  readonly activity = {
    running: 'Drafting the change',
    done: 'Drafted the change',
  };
  readonly definition = tool(
    this.name,
    `Propose new params (within the strategy's bounds) or limits for one of the user's paper runs. This changes nothing: it returns a card the user may apply with a tap. Pass only what changes; use null for the rest. Give the reason in one plain sentence. ${NO_CLAIMS}`,
    {
      runId: stringSchema,
      params: {
        type: ['array', 'null'],
        items: {
          type: 'object',
          properties: {
            name: stringSchema,
            value: { type: ['string', 'number'] },
          },
          required: ['name', 'value'],
          additionalProperties: false,
        },
      },
      limits: {
        type: ['object', 'null'],
        properties: Object.fromEntries(
          PROPOSABLE_LIMITS.map((f) => [f, nullableNumberSchema]),
        ),
        required: [...PROPOSABLE_LIMITS],
        additionalProperties: false,
      },
      reason: stringSchema,
    },
  );

  constructor(
    private readonly access: StrategyToolAccess,
    private readonly runs: StrategyRunStore,
    private readonly versions: StrategyVersionStore,
  ) {}

  availableFor(caller: DripCaller): boolean {
    return this.access.available(caller);
  }

  restoreArtifact(output: unknown) {
    return restoreProposalArtifact(output);
  }

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const ownerId = this.access.owner(context);
    const runId = required(input, 'runId');
    if (!UUID.test(runId))
      throw new BadRequestException('runId must be a run id');
    const reason = required(input, 'reason').slice(0, 300);
    const run = await this.runs.getRun(runId, ownerId);
    if (run.status === 'ended')
      throw new BadRequestException('This run has ended.');
    const [version, card] = await Promise.all([
      this.versions.getVersion(run.versionId),
      this.versions.card(run.versionId, ownerId),
    ]);

    let proposal: StrategyRunProposal | null;
    try {
      proposal = buildRunProposal(
        {
          id: runId,
          name: card.name,
          assets: run.assets,
          params: run.params,
          paramsSchema: version.paramsSchema,
          limits: run.limits,
        },
        {
          params: paramsFromInput(input.params),
          limits: limitsFromInput(input.limits),
          reason,
        },
      );
    } catch (e) {
      if (e instanceof InvalidProposalError)
        throw new BadRequestException(e.message);
      throw e;
    }
    if (!proposal)
      throw new BadRequestException(
        'Nothing would change: the run already has these params and limits.',
      );

    return {
      output: proposal,
      modelOutput: {
        runId,
        proposed: { params: proposal.params, limits: proposal.limits },
        next: 'Nothing has changed yet. The card shows the change; the user applies it with a tap if they agree.',
      },
      artifact: { type: 'strategy_run_proposal', data: proposal },
    };
  }
}

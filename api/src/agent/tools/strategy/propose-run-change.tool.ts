import { BadRequestException, Injectable } from '@nestjs/common';
import type { AgentArtifact } from '../../../../types/agent';
import type { Params } from '../../../../types/strategies';
import type { StrategyRunProposal } from '../../../../types/strategy-drafts';
import {
  describeLimits,
  LimitsError,
  parseLimits,
} from '../../../strategies/limits';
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

/** Limit fields the agent may propose; allowed assets and the version stay as they are. */
const LIMIT_FIELDS = [
  'maxPositionPct',
  'maxOrderUsd',
  'maxDrawdownPct',
  'maxDailyLossPct',
  'maxCostPctPerYear',
  'maxRoundTripBps',
] as const;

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
          LIMIT_FIELDS.map((f) => [f, nullableNumberSchema]),
        ),
        required: [...LIMIT_FIELDS],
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

    const given = paramsFrom(input.params);
    let nextParams: Params | null = null;
    const params: StrategyRunProposal['params'] = [];
    if (Object.keys(given).length) {
      // Throws 400 when a value is outside the version's bounds.
      const resolved = this.versions.resolveParams(
        version,
        { ...run.params, ...given },
        run.assets,
      );
      for (const [name, to] of Object.entries(resolved))
        if (to !== run.params[name])
          params.push({
            name,
            label: version.paramsSchema[name]?.label ?? name,
            from: run.params[name] ?? null,
            to,
          });
      if (params.length) nextParams = resolved;
    }

    const limitChanges = limitsFrom(input.limits);
    let nextLimits: StrategyRunProposal['nextLimits'] = null;
    let limits: StrategyRunProposal['limits'] = null;
    if (Object.keys(limitChanges).length) {
      try {
        const parsed = parseLimits(
          { ...run.limits, ...limitChanges },
          run.assets,
        );
        const from = describeLimits(run.limits);
        const to = describeLimits(parsed);
        if (to.some((line, i) => line !== from[i])) {
          nextLimits = parsed;
          limits = { from, to };
        }
      } catch (e) {
        if (e instanceof LimitsError) throw new BadRequestException(e.message);
        throw e;
      }
    }
    if (!nextParams && !nextLimits)
      throw new BadRequestException(
        'Nothing would change: the run already has these params and limits.',
      );

    const proposal: StrategyRunProposal = {
      runId,
      name: card.name,
      params,
      nextParams,
      limits,
      nextLimits,
      reason,
    };
    return {
      output: proposal,
      modelOutput: {
        runId,
        proposed: { params, limits },
        next: 'Nothing has changed yet. The card shows the change; the user applies it with a tap if they agree.',
      },
      artifact: { type: 'strategy_run_proposal', data: proposal },
    };
  }
}

function paramsFrom(value: unknown): Params {
  if (!Array.isArray(value)) return {};
  const out: Params = {};
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue;
    const { name, value: v } = item as { name?: unknown; value?: unknown };
    if (typeof name !== 'string' || !name.trim()) continue;
    if (typeof v === 'number' && Number.isFinite(v)) out[name.trim()] = v;
    else if (typeof v === 'string') out[name.trim()] = v.trim();
  }
  return out;
}

function limitsFrom(value: unknown): Record<string, number> {
  if (typeof value !== 'object' || value === null) return {};
  const out: Record<string, number> = {};
  for (const field of LIMIT_FIELDS) {
    const v = (value as Record<string, unknown>)[field];
    if (typeof v === 'number' && Number.isFinite(v)) out[field] = v;
  }
  return out;
}

import { Injectable } from '@nestjs/common';
import type { AgentArtifact } from '../../../../types/agent';
import type { StrategyDraftArtifact } from '../../../../types/strategy-drafts';
import {
  draftArtifact,
  StrategyDraftService,
} from '../../../strategies/strategy-drafts.service';
import type { DripCaller } from '../../../drip/drip-access';
import {
  nullableStringSchema,
  stringSchema,
  tool,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
  type ToolDefinition,
  type ToolInput,
} from '../agent-tool';
import { optionalString, required } from '../tool-input';
import { NO_CLAIMS, StrategyToolAccess } from './strategy-tool-access';

/** Restores a draft card from a stored draft tool output. */
export function restoreDraftArtifact(
  output: unknown,
): AgentArtifact | undefined {
  if (typeof output !== 'object' || output === null) return undefined;
  const data = output as Partial<StrategyDraftArtifact>;
  return typeof data.draftId === 'string'
    ? { type: 'strategy_draft', data: data as StrategyDraftArtifact } // checked: has a draft id
    : undefined;
}

export const draftModelOutput = (data: StrategyDraftArtifact) => ({
  draftId: data.draftId,
  status: data.status,
  assets: data.assets,
  next: `Oren is writing and testing this strategy in the background (usually 1 to 3 minutes). The card in chat shows progress and the rules when it is ready; the user starts it on paper from the card. Tell the user that briefly; do not describe rules that are not written yet. ${NO_CLAIMS}`,
});

@Injectable()
export class DraftStrategyTool implements AgentTool {
  readonly name = 'draftStrategy';
  private built?: ToolDefinition;

  constructor(
    private readonly access: StrategyToolAccess,
    private readonly drafts: StrategyDraftService,
  ) {}

  /** Built on first use: it lists the tickers the gates have history for. */
  get definition(): ToolDefinition {
    this.built ??= tool(
      this.name,
      `Start drafting a rule-based trading strategy from the user's idea. Oren writes the code, tests it against the gates (replay, parameter sweep, backtests next to buy-and-hold) and shows a rules card; it runs on paper only, and only the user can start it. Pass the user's idea in their own words as thesis. Choose the assets yourself: use the ones the user names, and when they name none or only describe a theme (such as "big tech", "energy" or "defensive"), pick up to 8 that fit from the tickers with long enough history: ${this.drafts.draftableTickers().join(', ')}. Returns at once with a draft id; the card shows progress. ${NO_CLAIMS}`,
      {
        thesis: stringSchema,
        assets: { type: ['array', 'null'], items: stringSchema },
        cadence: nullableStringSchema,
      },
    );
    return this.built;
  }

  availableFor(caller: DripCaller): boolean {
    return this.access.available(caller);
  }

  restoreArtifact(output: unknown) {
    return restoreDraftArtifact(output);
  }

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const ownerId = this.access.owner(context);
    const assets = Array.isArray(input.assets)
      ? input.assets.filter((a): a is string => typeof a === 'string')
      : null;
    const view = await this.drafts.create({
      ownerId,
      threadId: context.threadId ?? null,
      thesis: required(input, 'thesis'),
      assets,
      cadence: optionalString(input, 'cadence') ?? null,
      model: context.chatModel ?? null,
    });
    const data = draftArtifact(view);
    return {
      output: data,
      modelOutput: draftModelOutput(data),
      artifact: { type: 'strategy_draft', data },
    };
  }
}

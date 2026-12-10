import { BadRequestException, Injectable } from '@nestjs/common';
import { describeLimits } from '../../../strategies/limits';
import { StrategyRunStore } from '../../../strategies/strategy-runs.store';
import { StrategyVersionStore } from '../../../strategies/strategy-versions.store';
import type { DripCaller } from '../../../drip/drip-access';
import {
  stringSchema,
  tool,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { required } from '../tool-input';
import { NO_CLAIMS, StrategyToolAccess, UUID } from './strategy-tool-access';

const RECENT_EVENTS = 20;

@Injectable()
export class GetStrategyRunTool implements AgentTool {
  readonly name = 'getStrategyRun';
  readonly activity = {
    running: 'Checking the paper run',
    done: 'Checked the paper run',
  };
  readonly terminalSafe = true;
  readonly definition = tool(
    this.name,
    `Get one of the user's paper runs: status, params, limits and its recent decisions, each with the explanation Oren recorded when it happened. Quote those explanations; do not invent reasons. Read-only. ${NO_CLAIMS}`,
    { runId: stringSchema },
  );

  constructor(
    private readonly access: StrategyToolAccess,
    private readonly runs: StrategyRunStore,
    private readonly versions: StrategyVersionStore,
  ) {}

  availableFor(caller: DripCaller): boolean {
    return this.access.available(caller);
  }

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const ownerId = this.access.owner(context);
    const runId = required(input, 'runId');
    if (!UUID.test(runId))
      throw new BadRequestException('runId must be a run id');
    const run = await this.runs.getRun(runId, ownerId);
    const [events, card] = await Promise.all([
      this.runs.events(runId, ownerId, RECENT_EVENTS),
      this.versions.card(run.versionId, ownerId),
    ]);
    const output = {
      runId: run.id,
      name: card.name,
      versionId: run.versionId,
      mode: run.mode,
      status: run.status,
      holdReasons: run.holdReasons,
      assets: run.assets,
      params: run.params,
      limits: describeLimits(run.limits),
      lastDecisionAt: run.lastDecisionAt,
      nextAt: run.nextAt,
      events: events.map((e) => ({
        at: e.at,
        type: e.type,
        explanation: e.explanation,
      })),
    };
    return { output };
  }
}

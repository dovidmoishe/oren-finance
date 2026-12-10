import { BadRequestException, Injectable } from '@nestjs/common';
import {
  draftArtifact,
  StrategyDraftService,
} from '../../../strategies/strategy-drafts.service';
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
import { draftModelOutput, restoreDraftArtifact } from './draft-strategy.tool';
import { NO_CLAIMS, StrategyToolAccess, UUID } from './strategy-tool-access';

@Injectable()
export class ReviseStrategyTool implements AgentTool {
  readonly name = 'reviseStrategy';
  readonly activity = {
    running: 'Revising the strategy',
    done: 'Revised the strategy',
  };
  readonly definition = tool(
    this.name,
    `Draft a changed version of one of the user's strategies (or a built-in) from its versionId and the change they asked for, such as "check weekly instead of monthly". Oren rewrites and re-tests it in the background and shows a new rules card; the existing version and its runs are untouched. ${NO_CLAIMS}`,
    { versionId: stringSchema, change: stringSchema },
  );

  constructor(
    private readonly access: StrategyToolAccess,
    private readonly drafts: StrategyDraftService,
  ) {}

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
    const versionId = required(input, 'versionId');
    if (!UUID.test(versionId))
      throw new BadRequestException('versionId must be a version id');
    const view = await this.drafts.revise({
      ownerId,
      threadId: context.threadId ?? null,
      versionId,
      change: required(input, 'change'),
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

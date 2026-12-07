import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { PaidProviderToolBudget } from '../../common/rate-limit';
import type { DripCaller } from '../../drip/drip-access';
import { DripService } from '../../drip/drip.service';
import {
  AGENT_TOOLS,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
  type ToolDefinition,
} from './agent-tool';
import { asRecord } from './tool-input';

export type {
  AgentToolContext,
  AgentToolResult,
  ToolDefinition,
} from './agent-tool';

/** Offers the agent its tools and dispatches each call to the tool by name. */
@Injectable()
export class AgentToolRegistry {
  private readonly byName = new Map<string, AgentTool>();

  constructor(
    @Inject(AGENT_TOOLS) private readonly tools: readonly AgentTool[],
    private readonly paidTools: PaidProviderToolBudget,
    private readonly drip: DripService,
  ) {
    for (const tool of tools) {
      if (this.byName.has(tool.name))
        throw new Error(`Duplicate agent tool: ${tool.name}`);
      this.byName.set(tool.name, tool);
    }
  }

  getSchemas(caller: DripCaller = {}): ToolDefinition[] {
    return this.tools.flatMap((tool) =>
      tool.definition && availableFor(tool, caller) ? [tool.definition] : [],
    );
  }

  dripEnabledFor(caller: DripCaller = {}): boolean {
    return this.drip.enabledFor(caller);
  }

  async dispatch(
    name: string,
    args: unknown,
    context: AgentToolContext = {},
  ): Promise<AgentToolResult> {
    const input = asRecord(args);
    const tool = this.byName.get(name);
    // One charge per paid tool call. Internal fetches inside that call are not charged again.
    if (tool?.paid)
      this.paidTools.assertAllowed(context.walletAddress || 'unverified');
    if (!tool || !availableFor(tool, context))
      throw new BadRequestException(`Unknown agent tool: ${name}`);
    return tool.execute(input, context);
  }
}

function availableFor(tool: AgentTool, caller: DripCaller): boolean {
  return tool.availableFor?.(caller) ?? true;
}

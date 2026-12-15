import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { PaidProviderToolBudget } from '../../common/rate-limit';
import type { DripCaller } from '../../drip/drip-access';
import { DripService } from '../../drip/drip.service';
import type { AgentArtifact, AgentToolStatus } from '../../../types/agent';
import {
  AGENT_TOOLS,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
  type ToolActivityText,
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

  /** Whether the terminal may call this tool (on top of its own allowlist). */
  terminalSafe(name: string): boolean {
    return this.byName.get(name)?.terminalSafe === true;
  }

  /** The artifact a stored tool output shows when its thread is reopened, if the tool defines one. */
  artifactFromOutput(name: string, output: unknown): AgentArtifact | undefined {
    return this.byName.get(name)?.restoreArtifact?.(output);
  }

  /**
   * The user-facing text for a call in this status. A failed call keeps the step it was on.
   * Unknown tools get a generic line, never their raw name.
   */
  activityLabel(name: string, status: AgentToolStatus): string {
    const text = this.byName.get(name)?.activity ?? GENERIC_ACTIVITY;
    return status === 'completed' ? text.done : text.running;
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

const GENERIC_ACTIVITY: ToolActivityText = {
  running: 'Working on it',
  done: 'Done',
};

function availableFor(tool: AgentTool, caller: DripCaller): boolean {
  return tool.availableFor?.(caller) ?? true;
}

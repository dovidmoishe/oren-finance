import { Injectable } from '@nestjs/common';
import { ExecutionService } from '../../../execution/execution.service';
import {
  nullableBooleanSchema,
  tool,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { connectedWallet, optional } from '../tool-input';

@Injectable()
export class GetLimitOrdersTool implements AgentTool {
  readonly name = 'getLimitOrders';
  readonly activity = {
    running: 'Checking your limit orders',
    done: 'Checked your limit orders',
  };
  readonly definition = tool(
    this.name,
    'List the wallet open (and optionally historical) Jupiter Trigger limit orders.',
    { includeHistory: nullableBooleanSchema },
  );

  constructor(private readonly execution: ExecutionService) {}

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const orders = await this.execution.listLimitOrders(
      connectedWallet(context),
      { includeHistory: optional(input, 'includeHistory') === true },
    );
    return {
      output: orders,
      artifact: { type: 'limit_orders', data: orders },
    };
  }
}

import { Injectable } from '@nestjs/common';
import { ExecutionService } from '../../../execution/execution.service';
import type {
  AgentTool,
  AgentToolContext,
  AgentToolResult,
  ToolInput,
} from '../agent-tool';
import { connectedWallet, required } from '../tool-input';

/** Dispatched by the server for a reviewed basket; never offered to the model. */
@Injectable()
export class PrepareBasketPurchaseTool implements AgentTool {
  readonly name = 'prepareBasketPurchase';
  readonly activity = {
    running: 'Preparing the basket buy',
    done: 'Prepared the basket buy',
  };
  readonly paid = true;

  constructor(private readonly execution: ExecutionService) {}

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const prepared = await this.execution.prepareBasketPurchase({
      basketId: required(input, 'basketId'),
      wallet: connectedWallet(context),
    });
    return {
      output: prepared,
      artifact: { type: 'prepared_basket', data: prepared },
    };
  }
}

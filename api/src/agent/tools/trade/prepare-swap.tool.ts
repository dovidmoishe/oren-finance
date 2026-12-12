import { Injectable } from '@nestjs/common';
import { PriceMovedError } from '../../../common/errors/provider.errors';
import { ExecutionService } from '../../../execution/execution.service';
import type {
  AgentTool,
  AgentToolContext,
  AgentToolResult,
  ToolInput,
} from '../agent-tool';
import { connectedWallet, required } from '../tool-input';

/** Dispatched by the server for a reviewed quote; never offered to the model. */
@Injectable()
export class PrepareSwapTool implements AgentTool {
  readonly name = 'prepareSwap';
  readonly activity = {
    running: 'Preparing the trade',
    done: 'Prepared the trade',
  };

  constructor(private readonly execution: ExecutionService) {}

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    let prepared: Awaited<ReturnType<ExecutionService['prepare']>>;
    try {
      prepared = await this.execution.prepare(
        {
          quoteId: required(input, 'quoteId'),
          wallet: connectedWallet(context),
        },
        'agent',
      );
    } catch (err) {
      if (!(err instanceof PriceMovedError)) throw err;
      // Never execute the alternative: show it as a fresh quote the
      // user must review and approve themselves.
      const alternative = err.details?.alternative;
      return {
        output: {
          status: 'price_moved',
          message: err.message,
          priceMoved: err.details,
        },
        artifact: alternative
          ? { type: 'quote', data: alternative }
          : undefined,
      };
    }
    return {
      output: prepared,
      artifact: { type: 'prepared_swap', data: prepared },
    };
  }
}

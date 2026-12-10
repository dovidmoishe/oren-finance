import { Injectable } from '@nestjs/common';
import type { TradeIntent } from '../../../../types/execution';
import { ExecutionService } from '../../../execution/execution.service';
import { publicQuote } from '../../../execution/swap-terms';
import {
  nullableNumberSchema,
  nullableStringSchema,
  tool,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { optionalNumber, optionalString, required } from '../tool-input';

@Injectable()
export class GetSwapQuoteTool implements AgentTool {
  readonly name = 'getSwapQuote';
  readonly activity = {
    running: 'Getting a quote',
    done: 'Got a quote',
  };
  readonly paid = true;
  readonly definition = tool(
    this.name,
    'Get a Jupiter quote for buying or selling a stock.',
    {
      side: { type: 'string', enum: ['buy', 'sell'] },
      ticker: nullableStringSchema,
      assetId: nullableStringSchema,
      amountUsd: nullableNumberSchema,
      amount: nullableNumberSchema,
      preferredMint: nullableStringSchema,
      slippageBps: nullableNumberSchema,
    },
  );

  constructor(private readonly execution: ExecutionService) {}

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const intent: TradeIntent = {
      // The schema limits side to buy or sell; ExecutionService rejects others.
      side: required(input, 'side') as TradeIntent['side'],
      ticker: optionalString(input, 'ticker') ?? '',
      assetId: optionalString(input, 'assetId'),
      amountUsd: optionalNumber(input, 'amountUsd'),
      amount: optionalNumber(input, 'amount'),
      preferredMint: optionalString(input, 'preferredMint'),
      slippageBps: optionalNumber(input, 'slippageBps'),
      // Lets wallet-specific venues (Titan) compete for the route.
      wallet: context.walletAddress,
    };
    // Route payloads (instructions, lookup tables) are for the server
    // only; keep them out of the model's context, artifacts and the DB.
    const quote = publicQuote(await this.execution.getQuote(intent));
    return {
      output: quote,
      artifact: { type: 'quote', data: quote },
    };
  }
}

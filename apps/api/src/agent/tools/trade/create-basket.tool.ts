import { Injectable } from '@nestjs/common';
import type { BasketCandidate } from '../../../../types/execution';
import { ExecutionService } from '../../../execution/execution.service';
import {
  nullableStringSchema,
  numberSchema,
  stringSchema,
  tool,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { required, requiredNumber } from '../tool-input';

@Injectable()
export class CreateBasketTool implements AgentTool {
  readonly name = 'createBasket';
  readonly activity = {
    running: 'Building the basket',
    done: 'Built the basket',
  };
  readonly paid = true;
  readonly definition = tool(this.name, 'Planned basket creation tool.', {
    amountUsd: numberSchema,
    prompt: stringSchema,
    candidates: {
      type: ['array', 'null'],
      items: {
        type: 'object',
        properties: {
          assetId: stringSchema,
          ticker: stringSchema,
          name: nullableStringSchema,
          opportunityScore: numberSchema,
        },
        required: ['assetId', 'ticker', 'name', 'opportunityScore'],
        additionalProperties: false,
      },
    },
  });

  constructor(private readonly execution: ExecutionService) {}

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const basket = await this.execution.createBasket({
      amountUsd: requiredNumber(input, 'amountUsd'),
      prompt: required(input, 'prompt'),
      wallet: context.walletAddress,
      candidates: Array.isArray(input.candidates)
        ? // The strict tool schema fixes each candidate's shape, and
          // createBasket drops candidates without an asset id and ticker.
          (input.candidates as BasketCandidate[])
        : undefined,
    });
    return { output: basket, artifact: { type: 'basket', data: basket } };
  }
}

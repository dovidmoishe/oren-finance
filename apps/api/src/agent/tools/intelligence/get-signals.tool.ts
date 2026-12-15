import { Injectable } from '@nestjs/common';
import { IntelligenceService } from '../../../intelligence/intelligence.service';
import {
  stringSchema,
  tool,
  type AgentTool,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { AgentStockResolver } from '../stock-resolver';
import { required } from '../tool-input';

@Injectable()
export class GetSignalsTool implements AgentTool {
  readonly name = 'getSignals';
  readonly activity = {
    running: 'Reading the signals',
    done: 'Read the signals',
  };
  readonly paid = true;
  readonly definition = tool(
    this.name,
    'Get deterministic quantitative signals for a stock.',
    { assetIdOrTicker: stringSchema },
  );

  constructor(
    private readonly stocks: AgentStockResolver,
    private readonly intelligence: IntelligenceService,
  ) {}

  async execute(input: ToolInput): Promise<AgentToolResult> {
    const stock = await this.stocks.resolve(required(input, 'assetIdOrTicker'));
    return { output: await this.intelligence.getSignals(stock.id) };
  }
}

import { Injectable } from '@nestjs/common';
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
export class GetStockTool implements AgentTool {
  readonly name = 'getStock';
  readonly activity = {
    running: 'Looking up the stock',
    done: 'Looked up the stock',
  };
  readonly definition = tool(
    this.name,
    'Get canonical stock detail by asset id or ticker.',
    { assetIdOrTicker: stringSchema },
  );

  constructor(private readonly stocks: AgentStockResolver) {}

  async execute(input: ToolInput): Promise<AgentToolResult> {
    const stock = await this.stocks.resolve(required(input, 'assetIdOrTicker'));
    return { output: stock, artifact: { type: 'stock', data: stock } };
  }
}

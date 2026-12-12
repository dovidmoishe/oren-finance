import { Injectable } from '@nestjs/common';
import { MarketService } from '../../../market/market.service';
import {
  stringSchema,
  tool,
  type AgentTool,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { required } from '../tool-input';

@Injectable()
export class SearchStocksTool implements AgentTool {
  readonly name = 'searchStocks';
  readonly activity = {
    running: 'Searching stocks',
    done: 'Searched stocks',
  };
  readonly definition = tool(
    this.name,
    'Search canonical stocks by ticker or company name.',
    { query: stringSchema },
  );

  constructor(private readonly market: MarketService) {}

  async execute(input: ToolInput): Promise<AgentToolResult> {
    return {
      output: await this.market.searchStocks(required(input, 'query')),
    };
  }
}

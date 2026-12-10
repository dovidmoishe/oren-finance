import { Injectable } from '@nestjs/common';
import type { ChartRange } from '../../../../types/market';
import { MarketService } from '../../../market/market.service';
import {
  chartRangeSchema,
  stringSchema,
  tool,
  type AgentTool,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { AgentStockResolver } from '../stock-resolver';
import { optional, required } from '../tool-input';

@Injectable()
export class GetStockChartTool implements AgentTool {
  readonly name = 'getStockChart';
  readonly activity = {
    running: 'Loading the chart',
    done: 'Loaded the chart',
  };
  readonly paid = true;
  readonly definition = tool(this.name, 'Get normalized stock chart candles.', {
    assetIdOrTicker: stringSchema,
    range: chartRangeSchema,
  });

  constructor(
    private readonly stocks: AgentStockResolver,
    private readonly market: MarketService,
  ) {}

  async execute(input: ToolInput): Promise<AgentToolResult> {
    const stock = await this.stocks.resolve(required(input, 'assetIdOrTicker'));
    // The schema limits range to ChartRange values or null.
    const range = optional(input, 'range') as ChartRange | undefined;
    return { output: await this.market.getChart(stock.id, range ?? '1M') };
  }
}

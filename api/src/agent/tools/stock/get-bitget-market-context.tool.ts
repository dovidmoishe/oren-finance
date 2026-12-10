import { Injectable } from '@nestjs/common';
import type { ChartRange } from '../../../../types/market';
import { BitgetService } from '../../../bitget/bitget.service';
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
export class GetBitgetMarketContextTool implements AgentTool {
  readonly name = 'getBitgetMarketContext';
  readonly activity = {
    running: 'Checking market context',
    done: 'Checked market context',
  };
  readonly paid = true;
  readonly definition = tool(
    this.name,
    'Get live Bitget Reality tokenized-stock venue context: price, 24h movement, volume/turnover, bid/ask spread, normalized candles, trading periods, and US market sessions. Use for current, after-hours, overnight, weekend, or explicitly Bitget market questions. This is research context, not a Jupiter execution quote.',
    {
      assetIdOrTicker: stringSchema,
      range: chartRangeSchema,
    },
  );

  constructor(
    private readonly stocks: AgentStockResolver,
    private readonly bitget: BitgetService,
  ) {}

  async execute(input: ToolInput): Promise<AgentToolResult> {
    const stock = await this.stocks.resolve(required(input, 'assetIdOrTicker'));
    // The schema limits range to ChartRange values or null.
    const range = optional(input, 'range') as ChartRange | undefined;
    const context = await this.bitget.getMarketContext({
      assetId: stock.id,
      ticker: stock.ticker,
      referencePriceUsd: stock.price,
      range: range ?? '1D',
    });
    const agentContext = {
      ...context,
      totalCandleCount: context.candles.length,
      // Keep tool/SSE payloads lean while retaining recent raw OHLC evidence.
      candles: context.candles.slice(-20),
    };
    return {
      output: agentContext,
      artifact: { type: 'bitget_market', data: agentContext },
    };
  }
}

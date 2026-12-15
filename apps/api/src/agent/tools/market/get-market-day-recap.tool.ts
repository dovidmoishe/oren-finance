import { Injectable } from '@nestjs/common';
import { MarketDayRecapService } from '../../../market/calendar/market-day-recap.service';
import {
  stringSchema,
  tool,
  type AgentTool,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { required } from '../tool-input';
import { calendarAnswer } from './calendar-answer';

@Injectable()
export class GetMarketDayRecapTool implements AgentTool {
  readonly name = 'getMarketDayRecap';
  readonly activity = {
    running: 'Recapping the market day',
    done: 'Recapped the market day',
  };
  readonly definition = tool(
    this.name,
    "Get what happened in US markets on one New York date (YYYY-MM-DD): the day's US session hours, moves in the S&P 500, Nasdaq 100 and Russell 2000 tracking ETFs, the three biggest up and down moves among about twenty large US names, official macro releases with published values, and headlines published that day in Oren's ticker feeds (recent days only; headlinesAvailable says whether the feeds still reach that date). Prices are the tokenized-stock prices Oren trades; on closed days they reflect on-chain trading. Use for: what happened in the market on a day, why the market moved, a recap of a past or current day. Explain only from these numbers and headlines, cite each headline's link, and never invent a figure or a cause. Not the wallet P&L calendar (that is getTradingCalendarDay).",
    { date: stringSchema },
  );

  constructor(private readonly recaps: MarketDayRecapService) {}

  async execute(input: ToolInput): Promise<AgentToolResult> {
    return {
      output: await calendarAnswer(() =>
        this.recaps.getRecap(required(input, 'date')),
      ),
    };
  }
}

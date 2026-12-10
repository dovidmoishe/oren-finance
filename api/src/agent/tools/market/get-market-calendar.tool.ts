import { Injectable } from '@nestjs/common';
import { MarketCalendarService } from '../../../market/calendar/market-calendar.service';
import {
  nullableStringSchema,
  tool,
  type AgentTool,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { optionalString } from '../tool-input';
import { calendarAnswer } from './calendar-answer';

@Injectable()
export class GetMarketCalendarTool implements AgentTool {
  readonly name = 'getMarketCalendar';
  readonly activity = {
    running: 'Checking the market calendar',
    done: 'Checked the market calendar',
  };
  readonly definition = tool(
    this.name,
    "Get the US market calendar for today, the next 7 days (window week, default), or a from/to range of up to 31 days in YYYY-MM-DD: trading days, holidays, 1:00 p.m. ET early closes, and official US macro releases (FOMC decisions, CPI, the jobs report, GDP, PCE prices, PPI, retail sales, initial jobless claims) with official times, status, published actual and previous values, and source links. Use for: what's moving this week, when is CPI or the Fed, when is the next holiday or half day. There are no forecasts or consensus numbers; never invent one. Not the wallet P&L calendar (that is getTradingCalendar).",
    {
      window: { type: ['string', 'null'], enum: ['today', 'week', null] },
      from: nullableStringSchema,
      to: nullableStringSchema,
    },
  );

  constructor(private readonly calendar: MarketCalendarService) {}

  async execute(input: ToolInput): Promise<AgentToolResult> {
    const window = optionalString(input, 'window');
    return {
      output: await calendarAnswer(() =>
        this.calendar.getMarketCalendar({
          window: window === 'today' || window === 'week' ? window : null,
          from: optionalString(input, 'from'),
          to: optionalString(input, 'to'),
        }),
      ),
    };
  }
}

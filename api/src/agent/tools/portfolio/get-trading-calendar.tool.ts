import { Injectable } from '@nestjs/common';
import { PortfolioCalendarService } from '../../../portfolio/portfolio-calendar.service';
import {
  nullableStringSchema,
  tool,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { connectedWallet, optionalString } from '../tool-input';

@Injectable()
export class GetTradingCalendarTool implements AgentTool {
  readonly name = 'getTradingCalendar';
  readonly activity = {
    running: 'Opening your trading calendar',
    done: 'Opened your trading calendar',
  };
  readonly definition = tool(
    this.name,
    "Get observed daily portfolio P&L, event markers, and calendar summaries for the connected wallet. This is the user's own P&L journal, not US market hours, holidays, or economic releases.",
    {
      month: nullableStringSchema,
      start: nullableStringSchema,
      end: nullableStringSchema,
      timeZone: nullableStringSchema,
    },
  );

  constructor(private readonly calendar: PortfolioCalendarService) {}

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const calendar = await this.calendar.getCalendar(connectedWallet(context), {
      month: optionalString(input, 'month'),
      start: optionalString(input, 'start'),
      end: optionalString(input, 'end'),
      timeZone: optionalString(input, 'timeZone'),
    });
    return {
      output: calendar,
      artifact: { type: 'trading_calendar', data: calendar },
    };
  }
}

import { Injectable } from '@nestjs/common';
import { PortfolioCalendarService } from '../../../portfolio/portfolio-calendar.service';
import {
  nullableStringSchema,
  stringSchema,
  tool,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { connectedWallet, optionalString, required } from '../tool-input';

@Injectable()
export class GetTradingCalendarDayTool implements AgentTool {
  readonly name = 'getTradingCalendarDay';
  readonly activity = {
    running: 'Reading that trading day',
    done: 'Read that trading day',
  };
  readonly definition = tool(
    this.name,
    "Get a day drilldown of the connected wallet's own observed P&L, contributors, trades, vault events, agent events, and wallet activity. Not market hours.",
    {
      date: stringSchema,
      timeZone: nullableStringSchema,
    },
  );

  constructor(private readonly calendar: PortfolioCalendarService) {}

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const day = await this.calendar.getDay(
      connectedWallet(context),
      required(input, 'date'),
      { timeZone: optionalString(input, 'timeZone') },
    );
    return {
      output: day,
      artifact: { type: 'trading_calendar_day', data: day },
    };
  }
}

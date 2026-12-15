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
import { calendarAnswer, sessionMode } from './calendar-answer';

@Injectable()
export class IsMarketOpenTool implements AgentTool {
  readonly name = 'isMarketOpen';
  readonly activity = {
    running: 'Checking market hours',
    done: 'Checked market hours',
  };
  readonly definition = tool(
    this.name,
    "Check the US stock market's cash session (NYSE hours, America/New_York) now or at an ISO time with an offset. session: regular (09:30-16:00 ET, 13:00 on early-close days; default), extended (04:00-20:00 ET), or any (adds overnight). Returns the state, the day's hours in ET and UTC, the next open and close, and any holiday or early-close name. Use for: is the market open, when does it open or close, is a day a holiday or half day. Tokenized stocks can still trade on-chain while this session is closed, with prices that can drift from the stock and thinner liquidity. Issuer windows differ and are not in this answer: xStocks trade 24/7 but mint and redeem only on US business days; Ondo generally runs Sunday 8:05 p.m. to Friday 7:59 p.m. ET and halts on NYSE holidays except Off-Hours assets, with 24/7 mint and redeem only for SPYon, QQQon, CRCLon, NVDAon, TSLAon, and GOOGLon; Backpack on-chain holiday behaviour is unverified. This is not a swap-availability check and not the wallet P&L calendar.",
    {
      at: nullableStringSchema,
      session: {
        type: ['string', 'null'],
        enum: ['regular', 'extended', 'any', null],
      },
    },
  );

  constructor(private readonly calendar: MarketCalendarService) {}

  /** Synchronous answer; the registry's async dispatch turns throws into rejections. */
  execute(input: ToolInput): Promise<AgentToolResult> {
    return Promise.resolve({
      output: calendarAnswer(() =>
        this.calendar.isMarketOpen({
          at: optionalString(input, 'at'),
          session: sessionMode(input),
        }),
      ),
    });
  }
}

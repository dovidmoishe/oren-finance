import { z } from 'zod';
import { marketCalendarResult } from './market-calendar-result';
import { defineMcpTool, textError } from './mcp-tool';

export const isMarketOpenTool = defineMcpTool({
  name: 'is_market_open',
  title: 'Is the US market open',
  description:
    'Check the US stock market cash session (NYSE hours, America/New_York) now or at an ISO time with an offset. session is regular (default, 09:30-16:00 ET, 13:00 on early-close days), extended (04:00-20:00 ET), or any (adds overnight). Returns the state, the hours for that day in ET and UTC, the next open and close, and any holiday name. Tokenized stocks can still trade on-chain while the cash session is closed, so this is not a swap-availability check.',
  inputSchema: z.object({
    at: z.string().trim().max(40).optional(),
    session: z.enum(['regular', 'extended', 'any']).optional(),
  }),
  annotations: { readOnlyHint: true, openWorldHint: false },
  available: ({ connection }, deps) =>
    connection.tokenScopes.has('oren.read') && Boolean(deps.marketCalendar),
  handler: async (deps, { at, session }) => {
    const calendar = deps.marketCalendar;
    // `available` already requires the calendar; this keeps the type narrow.
    if (!calendar) return textError('The market calendar is unavailable.');
    return marketCalendarResult(() => calendar.isMarketOpen({ at, session }));
  },
});

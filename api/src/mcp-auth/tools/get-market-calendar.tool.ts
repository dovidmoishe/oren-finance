import { z } from 'zod';
import { marketCalendarResult } from './market-calendar-result';
import { defineMcpTool, textError } from './mcp-tool';

export const getMarketCalendarTool = defineMcpTool({
  name: 'get_market_calendar',
  title: 'Get the US market calendar',
  description:
    'Get US trading days, holidays, 1:00 p.m. ET early closes, and official US macro releases (FOMC, CPI, jobs report, GDP, PCE prices, PPI, retail sales, jobless claims) for today, the next 7 days (default), or a from/to range of up to 31 days (YYYY-MM-DD). Releases carry official times, status, published values, and source links from the publishing agency (BLS, BEA, Census Bureau, Labor Department, Federal Reserve Board). No forecasts or consensus. Keep the attribution notices in the result with the data.',
  inputSchema: z.object({
    window: z.enum(['today', 'week']).optional(),
    from: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    to: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  }),
  annotations: { readOnlyHint: true, openWorldHint: false },
  available: ({ connection }, deps) =>
    connection.tokenScopes.has('oren.read') && Boolean(deps.marketCalendar),
  handler: async (deps, { window, from, to }) => {
    const calendar = deps.marketCalendar;
    // `available` already requires the calendar; this keeps the type narrow.
    if (!calendar) return textError('The market calendar is unavailable.');
    return marketCalendarResult(() =>
      calendar.getMarketCalendar({ window, from, to }),
    );
  },
});

import type { CallToolResult } from '@modelcontextprotocol/server';
import { UsEquityCalendarRangeError } from '../../market/calendar/us-equity-calendar';
import { jsonResult, textError } from './mcp-tool';

/**
 * Same payloads as the copilot tools. Documented fallback: bad input is
 * reported as a tool error with its message, any other failure as a generic
 * "unavailable", so the MCP call itself never fails.
 */
export async function marketCalendarResult(
  work: () => unknown,
): Promise<CallToolResult> {
  try {
    return jsonResult(await work());
  } catch (error) {
    return textError(
      error instanceof UsEquityCalendarRangeError
        ? error.message
        : 'The market calendar is unavailable.',
    );
  }
}

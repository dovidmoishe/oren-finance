import { BadRequestException } from '@nestjs/common';
import { UsEquityCalendarRangeError } from '../../../market/calendar/us-equity-calendar';
import type { UsEquitySessionMode } from '../../../../types/market-calendar';
import type { ToolInput } from '../agent-tool';
import { optionalString } from '../tool-input';

export function sessionMode(input: ToolInput): UsEquitySessionMode | null {
  const value = optionalString(input, 'session');
  return value === 'regular' || value === 'extended' || value === 'any'
    ? value
    : null;
}

/** Bad dates or ranges are the model's input; report them as such. */
export function calendarAnswer<T>(work: () => T): T {
  try {
    const result = work();
    // `catch` keeps the promise's value type, so the result is still a T.
    return (
      result instanceof Promise
        ? result.catch((error: unknown) => {
            throw calendarError(error);
          })
        : result
    ) as T;
  } catch (error) {
    throw calendarError(error);
  }
}

function calendarError(error: unknown): unknown {
  return error instanceof UsEquityCalendarRangeError
    ? new BadRequestException(error.message)
    : error;
}

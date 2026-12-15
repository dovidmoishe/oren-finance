import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { z } from 'zod';

// Nest treats decorator data with a `transform` method as a pipe, and zod
// schemas have one, so the schema travels wrapped in an object.
const parsedBody = createParamDecorator(
  ({ schema }: { schema: z.ZodType }, context: ExecutionContext) =>
    schema.safeParse(context.switchToHttp().getRequest<Request>().body),
);

/**
 * Parses the JSON body with a zod schema and hands the handler the result,
 * success or not. Unlike a throwing pipe, this lets a route keep its own order
 * of checks (for example 503, then 401, then 400) and its plain-status replies.
 */
export const ParsedBody = (schema: z.ZodType) => parsedBody({ schema });

export type Parsed<Schema extends z.ZodType> = z.ZodSafeParseResult<
  z.output<Schema>
>;

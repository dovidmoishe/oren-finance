import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { LoggerModule } from 'nestjs-pino';
import { APP_ENV } from '../../config/constants';
import type { AppEnv } from '../../config/env.schema';

const REQUEST_ID_HEADER = 'x-request-id';
/** A caller-supplied id is kept only if it cannot smuggle anything into logs. */
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{8,128}$/;

/** Reuses the proxy's request id when it is safe, otherwise mints one, and echoes it back. */
export function requestId(
  request: IncomingMessage,
  response: ServerResponse,
): string {
  const header = request.headers[REQUEST_ID_HEADER];
  const incoming = Array.isArray(header) ? header[0] : header;
  const id =
    incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  response.setHeader(REQUEST_ID_HEADER, id);
  return id;
}

/** Path only: query strings can carry OAuth codes and tokens. */
export function loggedPath(url: string | undefined): string {
  return (url ?? '').split('?')[0];
}

/**
 * JSON logs through pino, wired as the Nest logger so every `Logger` call is
 * structured and carries the request id. Request logs keep method, path,
 * status and timing only: no headers, bodies or query strings, so tokens,
 * cookies, keys and signed transactions never reach the log.
 */
export const LoggingModule = LoggerModule.forRootAsync({
  inject: [APP_ENV],
  useFactory: (env: AppEnv) => ({
    pinoHttp: {
      level: env.LOG_LEVEL,
      base: { service: 'api', env: env.DEPLOYMENT_ENV },
      genReqId: requestId,
      autoLogging: {
        ignore: (request: IncomingMessage) =>
          loggedPath(request.url).startsWith('/api/health'),
      },
      serializers: {
        req: (request: { id: unknown; method: string; url: string }) => ({
          id: request.id,
          method: request.method,
          path: loggedPath(request.url),
        }),
        res: (response: { statusCode: number }) => ({
          statusCode: response.statusCode,
        }),
      },
    },
  }),
});

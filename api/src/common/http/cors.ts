import type {
  CorsOptions,
  CorsOptionsDelegate,
} from '@nestjs/common/interfaces/external/cors-options.interface';
import type { Request } from 'express';

/** The API's CORS_ORIGIN list: '*' allows any origin. */
export function corsOrigin(value: string): CorsOptions['origin'] {
  return value === '*'
    ? true
    : value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);
}

/**
 * Global CORS for the API, skipped for requests another handler owns (MCP
 * browser routes and oidc-provider send their own headers). `origin: false`
 * makes the cors middleware pass the request through untouched.
 */
export function apiCors(
  allowedOrigins: string,
  ownsCors: (req: Request) => boolean,
): CorsOptionsDelegate<Request> {
  const origin = corsOrigin(allowedOrigins);
  return (req, callback) =>
    callback(null, ownsCors(req) ? { origin: false } : { origin });
}

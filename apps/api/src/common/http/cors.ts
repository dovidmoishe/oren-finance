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
    callback(
      null,
      ownsCors(req)
        ? { origin: false }
        : { origin, exposedHeaders: [...EXPOSED_HEADERS] },
    );
}

/**
 * Request headers the web app sends to the API besides the usual ones: the
 * client limiter's device id and browser fingerprint (see api/src/abuse).
 * `allowedHeaders` is left unset on purpose: the cors middleware then allows
 * whatever a preflight asks for, these included, without listing every Privy
 * and consent header here. cors.spec.ts checks these stay allowed.
 */
export const CLIENT_IDENTITY_HEADERS = ['x-oren-device', 'x-oren-fp'] as const;

/** Response headers browsers may read: the wait on a 429 from the client limiter. */
export const EXPOSED_HEADERS = ['Retry-After'] as const;

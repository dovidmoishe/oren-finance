import {
  json,
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';

import { mcpClientKind } from './oauth-runtime';

const parseMcpJson = json({ limit: '100kb' });
const parseRegistrationJson = json({ limit: '32kb' });

/**
 * Cursor registers its custom-scheme callback without application_type, so
 * oidc-provider would treat it as a web client and reject the scheme. Mark only
 * recognized Cursor and Grok registrations as native for loopback handling.
 */
export function markNativeMcpRegistration(body: unknown): void {
  if (!body || typeof body !== 'object') return;
  const metadata = body as {
    redirect_uris?: unknown;
    application_type?: unknown;
  };
  if (
    metadata.application_type === undefined &&
    Array.isArray(metadata.redirect_uris) &&
    metadata.redirect_uris.every((uri) => typeof uri === 'string')
  ) {
    const kind = mcpClientKind(metadata.redirect_uris);
    if (kind === 'cursor' || kind === 'grok')
      metadata.application_type = 'native';
  }
}

/** Route-level parser for POST /oauth/reg only; oidc-provider reads req.body. */
export function mcpRegistrationBody(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  parseRegistrationJson(req, res, (error?: unknown) => {
    if (error) return next(error);
    markNativeMcpRegistration(req.body);
    next();
  });
}

/**
 * JSON-only parser for /mcp, installed by `registerBodyParsers`.
 *
 * It is scoped to /mcp so /oauth can keep reading the raw body. It is not the
 * function express.json() returns, which is named jsonParser: Nest's
 * ExpressAdapter treats a root middleware with that name as its global JSON
 * parser and would skip installing one if the app ever re-enabled Nest's
 * own parsers.
 */
export function registerMcpJsonBodyParser(app: Express) {
  app.use(
    '/mcp',
    function mcpJsonParser(req: Request, res: Response, next: NextFunction) {
      parseMcpJson(req, res, next);
    },
  );
}

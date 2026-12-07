import type { Response } from 'express';

/**
 * What an MCP or OAuth browser route answers. These routes keep their
 * pre-Nest wire format: bare statuses are sent with `sendStatus` (a plain-text
 * reason phrase), not Nest's JSON error body, because MCP clients and the
 * consent page depend on it.
 */
export type RouteReply =
  | { status: number; headers?: Record<string, string> }
  | { status: number; json: unknown; headers?: Record<string, string> }
  | { redirect: string; status: 303; headers?: Record<string, string> };

export const NO_STORE = { 'Cache-Control': 'no-store' } as const;

export const status = (
  code: number,
  headers?: Record<string, string>,
): RouteReply => (headers ? { status: code, headers } : { status: code });

export const json = (
  body: unknown,
  options: { status?: number; headers?: Record<string, string> } = {},
): RouteReply => ({
  status: options.status ?? 200,
  json: body,
  ...(options.headers ? { headers: options.headers } : {}),
});

export function writeReply(res: Response, reply: RouteReply): void {
  for (const [name, value] of Object.entries(reply.headers ?? {}))
    res.setHeader(name, value);
  if ('redirect' in reply) return res.redirect(reply.status, reply.redirect);
  if ('json' in reply) {
    res.status(reply.status).json(reply.json);
    return;
  }
  res.sendStatus(reply.status);
}

/** The bearer token of a browser request, if it sent exactly one. */
export function bearerToken(authorization: string | undefined) {
  return /^Bearer\s+(\S+)$/i.exec(authorization ?? '')?.[1];
}

export function headerValue(
  value: string | string[] | undefined,
): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Error class name only: messages from auth and providers can carry ids. */
export function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'Error';
}

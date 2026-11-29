import {
  raw,
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';

/** The three endpoints the Gloam SDK calls under `${base}/api/solana`. */
export type ForwardRoute = 'rpc' | 'relay' | 'spr';

/** Largest request body passed on. A relayed transaction is at most 4,096 bytes before base64. */
export const FORWARD_BODY_LIMIT = '1mb';
/** A proof can hold the connection while the enclave works. */
export const FORWARD_TIMEOUT_MS = 120_000;
const MAX_RPC_BATCH = 20;

/**
 * Cheap reads only. Sending and simulating are left out on purpose: adds are
 * broadcast by the approval path, and private sends go through the relay, so
 * a signed-in browser cannot use this route to push arbitrary transactions.
 */
export const RPC_METHODS: ReadonlySet<string> = new Set([
  'getAccountInfo',
  'getBalance',
  'getLatestBlockhash',
  'getMinimumBalanceForRentExemption',
  'getMultipleAccounts',
  'getSignatureStatuses',
  'getSlot',
  'getTokenAccountBalance',
  'isBlockhashValid',
]);

/** Request headers the Rings SDK sets and the prover or indexer reads. */
const REQUEST_HEADERS = [
  'accept',
  'content-type',
  'spr-tee',
  'spr-tee-enc',
  'spr-tee-ciphertext',
  'x-sync',
  'x-async',
] as const;

/** Response headers the SDK reads back. `spr-tee` marks an enclave-encrypted answer. */
export const RESPONSE_HEADERS = [
  'content-type',
  'retry-after',
  'spr-tee',
] as const;

export class ForwardRefused extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 405,
  ) {
    super(message);
    this.name = 'ForwardRefused';
  }
}

/** The upstream URL for one call. The sub-path only ever extends `/api/solana/spr/`. */
export function forwardTarget(
  base: string,
  route: ForwardRoute,
  subPath: string,
  query: string,
): string {
  if (route !== 'spr') {
    if (subPath) throw new ForwardRefused('Unknown endpoint', 404);
    return `${base}/api/solana/${route}${query}`;
  }
  if (
    !/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/.test(subPath) ||
    subPath.length > 200
  )
    throw new ForwardRefused('Unknown endpoint', 404);
  return `${base}/api/solana/spr/${subPath}${query}`;
}

/** Only the query string, kept as sent, and only for the indexer and prover. */
export function forwardQuery(route: ForwardRoute, originalUrl: string): string {
  const at = originalUrl.indexOf('?');
  if (at === -1) return '';
  if (route !== 'spr') throw new ForwardRefused('Unexpected query', 400);
  const query = originalUrl.slice(at);
  if (query.length > 2000) throw new ForwardRefused('Query too long', 400);
  return query;
}

export function forwardHeaders(
  incoming: Record<string, string | string[] | undefined>,
): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const name of REQUEST_HEADERS) {
    const value = incoming[name];
    if (typeof value === 'string') headers[name] = value;
  }
  return headers;
}

/** Refuses a JSON-RPC body that names a method outside the allowlist. */
export function assertAllowedRpc(body: Buffer | undefined): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse((body ?? Buffer.alloc(0)).toString('utf8'));
  } catch {
    throw new ForwardRefused('RPC body must be JSON', 400);
  }
  const calls: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
  if (calls.length === 0 || calls.length > MAX_RPC_BATCH)
    throw new ForwardRefused('Unsupported RPC batch size', 400);
  for (const call of calls) {
    const method =
      call && typeof call === 'object'
        ? (call as { method?: unknown }).method
        : undefined;
    if (typeof method !== 'string')
      throw new ForwardRefused('RPC call has no method', 400);
    if (!RPC_METHODS.has(method))
      throw new ForwardRefused(`RPC method not allowed: ${method}`, 403);
  }
}

/** What each route accepts. The RPC is POST only; the relay answers its status on GET. */
export function assertForwardMethod(route: ForwardRoute, method: string): void {
  const allowed = route === 'rpc' ? ['POST'] : ['GET', 'POST'];
  if (!allowed.includes(method))
    throw new ForwardRefused('Method not allowed', 405);
}

const readForwardBody = raw({ type: () => true, limit: FORWARD_BODY_LIMIT });

/**
 * Keeps the forwarded bytes exactly as sent. Proof requests are encrypted
 * octet streams and JSON must not be re-serialized, so these routes read the
 * raw body before Nest's JSON parser sees them. Scoped to /api/solana, and
 * wrapped so Nest does not mistake it for its own global parser.
 */
export function registerSolanaForwardBody(app: Express) {
  app.use(
    '/api/solana',
    function solanaForwardBody(
      req: Request,
      res: Response,
      next: NextFunction,
    ) {
      readForwardBody(req, res, next);
    },
  );
}

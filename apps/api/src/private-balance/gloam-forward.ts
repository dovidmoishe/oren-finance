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

/**
 * `sendTransaction` is allowed for one purpose: rebroadcasting a transaction
 * Gloam's relay already signed as fee payer (the SDK resends it every few
 * seconds until it lands). Anything else would let a signed-in page push
 * arbitrary transactions through Gloam's RPC, so it is refused.
 */
export const RELAYED_SEND_METHOD = 'sendTransaction';

/** The calls in a JSON-RPC body, refusing anything that is not one. */
function rpcCalls(
  body: Buffer | undefined,
): { method: string; params?: unknown }[] {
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
  }
  return calls as { method: string; params?: unknown }[];
}

/** Refuses a JSON-RPC body that names a method outside the allowlist. */
export function assertAllowedRpc(body: Buffer | undefined): void {
  for (const { method } of rpcCalls(body))
    if (!RPC_METHODS.has(method))
      throw new ForwardRefused(`RPC method not allowed: ${method}`, 403);
}

/**
 * The base64 transactions a body asks to send, or undefined when it sends
 * nothing. A send must be the only call in its body.
 */
export function relayedSendPayload(
  body: Buffer | undefined,
): string | undefined {
  const calls = rpcCalls(body);
  const sends = calls.filter((call) => call.method === RELAYED_SEND_METHOD);
  if (sends.length === 0) return undefined;
  if (calls.length !== 1)
    throw new ForwardRefused('Send one transaction per request', 400);
  const params = sends[0].params;
  const wire = Array.isArray(params) ? (params[0] as unknown) : undefined;
  const options = Array.isArray(params) ? (params[1] as unknown) : undefined;
  if (
    typeof wire !== 'string' ||
    wire.length === 0 ||
    wire.length > 8192 ||
    !options ||
    typeof options !== 'object' ||
    (options as { encoding?: unknown }).encoding !== 'base64'
  )
    throw new ForwardRefused('Unsupported transaction', 400);
  return wire;
}

/** The fee payer of a serialized transaction (any version the Rings SDK builds). */
export async function transactionFeePayer(base64: string): Promise<string> {
  const kit = await import('@solana/kit');
  try {
    const tx = kit
      .getTransactionDecoder()
      .decode(Buffer.from(base64, 'base64'));
    const message = kit
      .getCompiledTransactionMessageDecoder()
      .decode(tx.messageBytes) as { staticAccounts?: readonly string[] };
    const payer = message.staticAccounts?.[0];
    if (!payer) throw new Error('no fee payer');
    // The payer must also have signed: a relay-paid transaction carries the relay's signature.
    const signature = (
      tx.signatures as Readonly<Record<string, Uint8Array | null>>
    )[payer];
    if (!signature || signature.every((byte) => byte === 0))
      throw new Error('payer did not sign');
    return payer;
  } catch {
    throw new ForwardRefused('Unsupported transaction', 400);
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

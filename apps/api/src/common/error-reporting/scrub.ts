import { createHmac, randomBytes } from 'node:crypto';
import type { Breadcrumb, ErrorEvent, StackFrame } from '@sentry/core';

/**
 * Removes secrets and personal data from an error event before it leaves the
 * process. Pure: the same event always scrubs to the same result.
 *
 * Wallet addresses and signatures are replaced by a short keyed hash, so two
 * events about the same wallet in one process still match, without sending
 * the address.
 */

const REDACTED = '[redacted]';

/** Object keys whose values are never sent, whatever they hold. */
const SECRET_KEY =
  /secret|passw|token|api.?key|private|seed|mnemonic|signature|authorization|cookie|transaction|signed|email|dsn|postgres_url|connection/i;

const TEXT_RULES: ReadonlyArray<[RegExp, (match: string) => string]> = [
  // Query strings carry API keys (?api-key=, ?token=); keep only the path.
  [
    /(https?:\/\/[^\s?#"'`]+)\?[^\s#"'`]*/gi,
    (match) => `${match.split('?')[0]}?[query]`,
  ],
  // A Telegram bot token, which the Bot API puts in the path (/bot<id>:<secret>/).
  [/\bbot\d+:[\w-]+/gi, () => 'bot[token]'],
  // Keys in the path, such as an Alchemy RPC URL (/v2/<key>).
  [
    /(\/v\d+\/)[\w-]{20,}/g,
    (match) => `${match.slice(0, match.indexOf('/', 1) + 1)}[key]`,
  ],
  // Database driver errors list the query's bound values after "params:".
  [/params:[^\n]*/gi, () => 'params: [redacted]'],
  // Connection strings carry credentials.
  [/\b(?:postgres(?:ql)?|redis|rediss|mysql):\/\/\S+/gi, () => '[db-url]'],
  [/\bBearer\s+[\w.~+/-]+=*/gi, () => 'Bearer [token]'],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, () => '[jwt]'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, () => '[email]'],
  // Serialized transactions and other base64 blobs.
  [/[A-Za-z0-9+/]{100,}={0,2}/g, () => '[bytes]'],
  [/\b(?:0x)?[0-9a-f]{64,}\b/gi, () => '[hex]'],
  // Solana addresses (32–44) and signatures (87–88) in base58.
  [/\b[1-9A-HJ-NP-Za-km-z]{32,88}\b/g, (match) => `[addr:${shortHash(match)}]`],
];

/**
 * Keyed per process, so events about one wallet still group within a run but
 * nobody holding a list of wallets can match a hash back to one.
 */
const HASH_KEY = randomBytes(32);

function shortHash(value: string): string {
  return createHmac('sha256', HASH_KEY).update(value).digest('hex').slice(0, 8);
}

export function scrubText(value: string): string {
  return TEXT_RULES.reduce(
    (text, [pattern, replace]) => text.replace(pattern, replace),
    value,
  );
}

const MAX_DEPTH = 6;

/** Scrubs every string in a JSON-like value; drops values under secret keys. */
export function scrubValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return scrubText(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[depth]';
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      key,
      SECRET_KEY.test(key) ? REDACTED : scrubValue(inner, depth + 1),
    ]),
  );
}

function scrubRecord<T extends object>(value: T | undefined): T | undefined {
  // scrubValue keeps an object's shape; only string leaves change.
  return value === undefined ? undefined : (scrubValue(value) as T);
}

export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb {
  return {
    ...breadcrumb,
    message:
      breadcrumb.message === undefined
        ? undefined
        : scrubText(breadcrumb.message),
    data: scrubRecord(breadcrumb.data),
  };
}

/** Drops local variables and scrubs the source lines shown around a frame. */
function scrubFrame({ vars: _vars, ...frame }: StackFrame): StackFrame {
  return {
    ...frame,
    context_line:
      frame.context_line === undefined
        ? undefined
        : scrubText(frame.context_line),
    pre_context: frame.pre_context?.map(scrubText),
    post_context: frame.post_context?.map(scrubText),
  };
}

export function scrubEvent(event: ErrorEvent): ErrorEvent {
  const { request, user } = event;
  // Trace ids are random hex that can look like an address; Sentry rejects a
  // changed one, and they carry no data.
  const { trace, ...contexts } = event.contexts ?? {};
  return {
    ...event,
    message: event.message === undefined ? undefined : scrubText(event.message),
    logentry: event.logentry && {
      ...event.logentry,
      message:
        event.logentry.message === undefined
          ? undefined
          : scrubText(event.logentry.message),
      params: event.logentry.params && scrubRecord(event.logentry.params),
    },
    // Bodies, headers, cookies and query strings can hold tokens and wallets.
    request: request && {
      method: request.method,
      url: request.url === undefined ? undefined : scrubText(request.url),
    },
    // Only the internal user id; never email, IP or wallet.
    user: user?.id === undefined ? undefined : { id: user.id },
    exception: event.exception && {
      ...event.exception,
      values: event.exception.values?.map((exception) => ({
        ...exception,
        value:
          exception.value === undefined
            ? undefined
            : scrubText(exception.value),
        stacktrace: exception.stacktrace && {
          ...exception.stacktrace,
          frames: exception.stacktrace.frames?.map(scrubFrame),
        },
      })),
    },
    breadcrumbs: event.breadcrumbs?.map(scrubBreadcrumb),
    extra: scrubRecord(event.extra),
    contexts: event.contexts && {
      ...scrubRecord(contexts),
      ...(trace ? { trace } : {}),
    },
    tags: scrubRecord(event.tags),
  };
}

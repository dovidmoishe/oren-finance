/**
 * Errors the loop can tell apart. A gateway failure carries whether a retry
 * can help; everything else stops the run with a plain reason.
 */

export type ModelErrorKind =
  /** Too many requests; wait and retry. */
  | 'rate_limited'
  /** Provider or network trouble; retry. */
  | 'unavailable'
  | 'timeout'
  /** The request would cost more than its cap. */
  | 'budget_exceeded'
  /** The gateway's security filter blocked the request. */
  | 'blocked'
  | 'auth'
  | 'bad_request'
  /** The gateway answered with a different model than the one asked for. */
  | 'model_mismatch'
  | 'bad_response';

const RETRYABLE: ReadonlySet<ModelErrorKind> = new Set([
  'rate_limited',
  'unavailable',
  'timeout',
]);

export class ModelError extends Error {
  readonly retryable: boolean;
  constructor(
    readonly kind: ModelErrorKind,
    message: string,
    readonly options: {
      status?: number;
      /** Server-advised wait before a retry. */
      retryAfterMs?: number;
      requestId?: string | null;
    } = {},
  ) {
    super(message);
    this.name = 'ModelError';
    this.retryable = RETRYABLE.has(kind);
  }
}

/** Thrown by a tool to stop the whole run, not just fail the call. */
export class ToolFatalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolFatalError';
  }
}

export class AbortedError extends Error {
  constructor(message = 'The run was cancelled') {
    super(message);
    this.name = 'AbortedError';
  }
}

export function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new AbortedError();
}

/** Resolves after `ms`, or rejects as soon as the signal aborts. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new AbortedError());
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AbortedError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

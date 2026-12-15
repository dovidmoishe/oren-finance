import type { ErrorEvent, Transport } from '@sentry/core';
import * as Sentry from '@sentry/node';
import { FingerprintBudget } from './fingerprint-budget';
import { scrubBreadcrumb, scrubEvent } from './scrub';

/**
 * The house pattern for error reporting: processes call `initErrorReporting`
 * once at boot, and code reports through `reportError`. Without a DSN nothing
 * is sent and `reportError` does nothing.
 *
 * Only the API and the notification worker initialize reporting. The signer
 * gate never does: it is isolated from the internet on purpose, and the API
 * reports its failures from the client side.
 */

export type ReportSource = 'http' | 'job' | 'notification';

export interface ReportContext {
  source: ReportSource;
  /** Low-cardinality labels such as a job name or route pattern. */
  tags?: Record<string, string | number>;
  /** Groups events; defaults to Sentry's own grouping by stack. */
  fingerprint?: string[];
}

export interface ErrorReportingSettings {
  dsn: string | undefined;
  /** Process name, such as "api" or "notification-worker". */
  service: string;
  environment: string | undefined;
  release: string | null | undefined;
  /** Tests send through a fake transport; production uses Sentry's. */
  transport?: (
    options: Parameters<typeof Sentry.makeNodeTransport>[0],
  ) => Transport;
  /** Events per fingerprint per hour before the rest are dropped. */
  hourlyLimitPerFingerprint?: number;
}

const HOUR_MS = 60 * 60 * 1000;

/** Which consecutive job failures are reported: the first, then a few milestones. */
export function isReportedFailureCount(consecutiveFailures: number): boolean {
  return (
    consecutiveFailures === 1 ||
    consecutiveFailures === 3 ||
    consecutiveFailures === 10 ||
    (consecutiveFailures > 0 && consecutiveFailures % 100 === 0)
  );
}

/**
 * What the hourly cap counts by: the explicit fingerprint, else the error type,
 * where it was reported from (route or job) and the innermost frame of our own
 * code. Library frames are skipped, or every database error would share a key
 * and one noisy query would hide a different bug.
 */
export function budgetKey(event: ErrorEvent): string {
  if (event.fingerprint?.length) return event.fingerprint.join('|');
  const exception = event.exception?.values?.at(-1);
  const frame = exception?.stacktrace?.frames?.findLast(
    (candidate) => candidate.in_app !== false,
  );
  return [
    exception?.type ?? 'message',
    event.tags?.source ?? '',
    event.tags?.route ?? event.tags?.job ?? '',
    frame ? `${frame.filename ?? ''}:${frame.function ?? ''}` : '',
    exception ? '' : (event.message ?? ''),
  ].join('|');
}

/** Starts reporting for this process. Returns false when no DSN is set. */
export function initErrorReporting(settings: ErrorReportingSettings): boolean {
  if (!settings.dsn) return false;
  const budget = new FingerprintBudget(
    settings.hourlyLimitPerFingerprint ?? 20,
    HOUR_MS,
  );
  Sentry.init({
    dsn: settings.dsn,
    environment: settings.environment ?? 'development',
    release: settings.release ?? undefined,
    serverName: settings.service,
    initialScope: { tags: { service: settings.service } },
    // Collect no user info, cookies, headers, bodies or query strings; the
    // scrubber below is the second line of defence.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
    },
    // Errors only: no tracing, profiling or logs, to stay within the quota.
    tracesSampleRate: 0,
    // Otherwise the client hooks the module loader and rewrites libraries
    // (express, Nest, koa, pg, ioredis) as they load.
    enableRuntimeChannelInjection: false,
    maxBreadcrumbs: 30,
    // Uncaught errors and rejections are reported; nothing is auto-instrumented.
    // Both still end the process, as Node does without Sentry: any
    // unhandledRejection listener (including Sentry's "warn" mode) would
    // otherwise keep a broken process running.
    defaultIntegrations: false,
    integrations: [
      Sentry.onUncaughtExceptionIntegration(),
      Sentry.onUnhandledRejectionIntegration({ mode: 'strict' }),
      Sentry.linkedErrorsIntegration(),
      // No dedupe: it drops a job's 3rd and 10th failure as repeats of the
      // 1st. The hourly cap below limits volume instead.
      Sentry.functionToStringIntegration(),
      Sentry.nodeContextIntegration(),
      Sentry.contextLinesIntegration(),
    ],
    ...(settings.transport ? { transport: settings.transport } : {}),
    beforeBreadcrumb: (breadcrumb) =>
      breadcrumb.category === 'console' ? null : scrubBreadcrumb(breadcrumb),
    beforeSend: (event) => {
      const scrubbed = scrubEvent(event);
      return budget.allow(budgetKey(scrubbed)) ? scrubbed : null;
    },
  });
  return true;
}

/** Reports an unexpected error. Does nothing when reporting is off. */
export function reportError(error: unknown, context: ReportContext): void {
  if (!Sentry.isInitialized()) return;
  Sentry.withScope((scope) => {
    scope.setTag('source', context.source);
    if (context.tags) scope.setTags(context.tags);
    if (context.fingerprint) scope.setFingerprint(context.fingerprint);
    Sentry.captureException(error);
  });
}

/** Waits for queued events before a process exits. */
export async function flushErrorReporting(timeoutMs = 2_000): Promise<void> {
  if (Sentry.isInitialized()) await Sentry.flush(timeoutMs);
}

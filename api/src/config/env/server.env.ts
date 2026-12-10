import { Logger } from '@nestjs/common';
import { z } from 'zod';
import {
  choice,
  integerAtLeast,
  InvalidEnvError,
  requiredText,
  text,
} from '../env-fields';

const logger = new Logger('Config');

export const LOG_LEVELS = [
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Process, HTTP and database settings. */
export interface ServerEnv {
  DEPLOYMENT_ENV?: 'production' | 'development' | 'preview';
  PREVIEW_PR_NUMBER?: number | null;
  COMMIT_SHA?: string | null;
  PORT: number;
  CORS_ORIGIN: string;
  POSTGRES_URL: string;
  /** How many reverse-proxy hops may set X-Forwarded-For. Never stored. */
  TRUST_PROXY_HOPS: number;
  /** New pasted-address Wrapped scans allowed for everyone in a rolling hour. */
  WRAPPED_LOOKUP_SCANS_PER_HOUR: number;
  NODE_ENV?: string;
  /** pino level for API logs. Default info. */
  LOG_LEVEL: LogLevel;
  /** Process-manager hints: SEC fetches run only in a single worker process. */
  NODE_APP_INSTANCE?: string;
  WEB_CONCURRENCY?: string;
}

export const serverFields = {
  // Read raw: deploymentCapabilities applies its own rules to these.
  DEPLOYMENT_ENV: z.unknown().optional(),
  NODE_ENV: text(),
  PREVIEW_PR_NUMBER: z.unknown().optional(),
  COMMIT_SHA: z.unknown().optional(),
  PORT: text().transform((value, ctx) => {
    const port = Number(value ?? 3000);
    if (Number.isFinite(port) && port > 0) return port;
    ctx.addIssue({ code: 'custom', message: `is invalid: ${value}` });
    return z.NEVER;
  }),
  CORS_ORIGIN: text(),
  DOMAIN: text(),
  POSTGRES_URL: requiredText(),
  LOG_LEVEL: choice(
    LOG_LEVELS,
    'info',
    (value) => `must be one of ${LOG_LEVELS.join(', ')}, got "${value}"`,
  ),
  NODE_APP_INSTANCE: text(),
  WEB_CONCURRENCY: text(),
  TRUST_PROXY_HOPS: integerAtLeast(0, 1),
  WRAPPED_LOOKUP_SCANS_PER_HOUR: integerAtLeast(1, 30),
};

/**
 * Browser origins allowed by the general CORS handler. Outside production an
 * unset value keeps the permissive `*` default for local work. In production
 * `*` is never used: fall back to the app origin (MCP_APP_ORIGIN, then
 * https://DOMAIN, which Caddy already serves) and warn, so a deploy without an
 * explicit CORS_ORIGIN keeps working while still being locked to the app.
 */
export function resolveCorsOrigin(
  settings: {
    configured: string | undefined;
    appOrigin: string | undefined;
    domain: string | undefined;
  },
  environment: string | undefined,
): string {
  const { configured, appOrigin, domain } = settings;
  if (environment !== 'production') return configured ?? '*';
  if (configured && configured !== '*') return configured;

  const candidate = appOrigin ?? (domain ? `https://${domain}` : undefined);
  if (!candidate)
    throw new InvalidEnvError(
      'CORS_ORIGIN must name the app origin in production (or set MCP_APP_ORIGIN or DOMAIN)',
    );
  let origin: string;
  try {
    origin = new URL(candidate).origin;
  } catch {
    throw new InvalidEnvError(
      `Cannot derive a CORS origin from "${candidate}"`,
    );
  }
  if (origin === 'null')
    throw new InvalidEnvError(
      `Cannot derive a CORS origin from "${candidate}"`,
    );
  logger.warn(
    `CORS_ORIGIN is ${configured ? '"*"' : 'unset'} in production; allowing only ${origin}. Set CORS_ORIGIN explicitly.`,
  );
  return origin;
}

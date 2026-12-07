import { z } from 'zod';

/**
 * Field builders shared by every process's environment schema (API, signer
 * gate, CLIs). Each field reads one raw value the same way: strings are
 * trimmed, numbers and booleans are stringified, and blank or other values
 * count as unset.
 */

/** Thrown at boot when the environment is invalid. Messages never include values of secrets. */
export class InvalidEnvError extends Error {
  override name = 'InvalidEnvError';
}

const MISSING = 'is required';

export function readValue(raw: unknown): string | undefined {
  const value =
    typeof raw === 'string'
      ? raw.trim()
      : typeof raw === 'number' || typeof raw === 'boolean'
        ? String(raw)
        : '';
  return value || undefined;
}

const TRUE_WORDS = ['1', 'true', 'yes', 'on'];
const FALSE_WORDS = ['0', 'false', 'no', 'off'];

/** Optional trimmed text. */
export const text = () => z.unknown().optional().transform(readValue);

/** Text that must be set. */
export const requiredText = () =>
  text().transform((value, ctx) => {
    if (value) return value;
    ctx.addIssue({ code: 'custom', message: MISSING });
    return z.NEVER;
  });

/** A URL with any trailing slash removed. */
export const baseUrl = (fallback: string) =>
  text().transform((value) => (value ?? fallback).replace(/\/$/, ''));

/** 1/true/yes/on and 0/false/no/off, case-insensitive; anything else is the fallback. */
export const flag = (fallback: boolean) =>
  text().transform((value) => {
    const normalized = value?.toLowerCase();
    if (normalized && TRUE_WORDS.includes(normalized)) return true;
    if (normalized && FALSE_WORDS.includes(normalized)) return false;
    return fallback;
  });

/** True only for the exact string "true", for processes that never accepted the wider spellings. */
export const strictFlag = () =>
  z
    .unknown()
    .optional()
    .transform((raw) => raw === 'true');

/** Comma-separated values, trimmed, blanks dropped. */
export const list = () =>
  text().transform((value) =>
    (value ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );

export const integerAtLeast = (minimum: number, fallback: number) =>
  text().transform((value, ctx) => {
    const parsed = Number(value ?? fallback);
    if (Number.isInteger(parsed) && parsed >= minimum) return parsed;
    ctx.addIssue({
      code: 'custom',
      message: `must be an integer >= ${minimum}, got "${value}"`,
    });
    return z.NEVER;
  });

/** A positive finite number, or undefined when unset so the caller can pick a default. */
export const optionalPositiveNumber = () =>
  text().transform((value, ctx) => {
    if (value == null) return undefined;
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
    ctx.addIssue({
      code: 'custom',
      message: `must be a positive number, got "${value}"`,
    });
    return z.NEVER;
  });

export const positiveNumber = (fallback: number) =>
  optionalPositiveNumber().transform((value) => value ?? fallback);

/** Integer basis points in 1..10000. */
export const bps = (fallback: number) =>
  text().transform((value, ctx) => {
    const parsed = value == null ? fallback : Number(value);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 10_000)
      return parsed;
    ctx.addIssue({
      code: 'custom',
      message: `must be an integer from 1 to 10000, got "${value}"`,
    });
    return z.NEVER;
  });

/** One of `choices`, compared lowercase. */
export const choice = <T extends string>(
  choices: readonly T[],
  fallback: T,
  message: (value: string) => string,
) =>
  text().transform((value, ctx) => {
    const normalized = (value ?? fallback).toLowerCase();
    const match = choices.find((item) => item === normalized);
    if (match) return match;
    ctx.addIssue({ code: 'custom', message: message(normalized) });
    return z.NEVER;
  });

function describeIssues(issues: readonly z.core.$ZodIssue[]): string {
  const missing = issues
    .filter((issue) => issue.message === MISSING)
    .map((issue) => issue.path.join('.'));
  const others = issues
    .filter((issue) => issue.message !== MISSING)
    .map((issue) => {
      const key = issue.path.join('.');
      return key ? `${key} ${issue.message}` : issue.message;
    });
  return [
    ...(missing.length > 0
      ? [`Missing required environment variables: ${missing.join(', ')}`]
      : []),
    ...others,
  ].join('; ');
}

/** Parses `source` with `schema`, throwing one InvalidEnvError that lists every problem. */
export function parseEnv<T extends z.ZodType>(
  schema: T,
  source: Record<string, unknown>,
): z.output<T> {
  const result = schema.safeParse(source);
  if (!result.success)
    throw new InvalidEnvError(describeIssues(result.error.issues));
  return result.data;
}

/** Throws when any of `keys` is unset, naming every missing one. */
export function requireSet<T extends object>(
  fields: T,
  keys: readonly (keyof T & string)[],
) {
  const missing = keys.filter((key) => !fields[key]);
  if (missing.length > 0)
    throw new InvalidEnvError(
      `Missing required environment variable: ${missing.join(', ')}`,
    );
}

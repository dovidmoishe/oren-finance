// Pure mandate checks: no I/O, so every denial is testable without a database.
import { defineStateMachine } from '../../common/state/transition';
import type {
  MandateDenial,
  MandateJobStatus,
  MandateMode,
  MandatePermission,
  MandateStatus,
  MandateVersionStatus,
} from './mandates.types';

export const MANDATE_PERMISSIONS: readonly MandatePermission[] = [
  'test',
  'compare',
  'start',
  'retire',
];
/** What a research mandate may do, and the default for every new mandate. */
export const RESEARCH_PERMISSIONS: readonly MandatePermission[] = [
  'test',
  'compare',
];
export const MAX_MANDATE_DAYS = 90;
export const PROPOSAL_DAYS = 7;
const DAY_MS = 86_400_000;

/** The CHECK constraints in migration 0063 hold the same values. */
export const mandateStates = defineStateMachine<MandateStatus>(
  'strategy_mandate',
  {
    pending: ['active', 'revoked'],
    active: ['active', 'revoked'],
    revoked: [],
  },
);
export const mandateVersionStates = defineStateMachine<MandateVersionStatus>(
  'strategy_mandate_version',
  {
    proposed: ['approved', 'discarded'],
    approved: ['superseded'],
    superseded: [],
    discarded: [],
  },
);
export const mandateJobStates = defineStateMachine<MandateJobStatus>(
  'strategy_mandate_job',
  {
    running: ['done', 'failed', 'abandoned'],
    done: [],
    failed: [],
    abandoned: [],
  },
);

/** The proposal breaks a mandate rule; the message is safe to show. */
export class InvalidMandateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidMandateError';
  }
}

/**
 * Settles mode and permissions. Research is the default and nothing is
 * inferred: paper mode alone grants only research permissions, and `start`
 * or `retire` appear only when the owner listed them.
 */
export function resolvePermissions(
  mode: MandateMode | undefined,
  permissions: readonly string[] | undefined,
): { mode: MandateMode; permissions: MandatePermission[] } {
  const resolvedMode = mode ?? 'research';
  const requested = permissions ?? RESEARCH_PERMISSIONS;
  if (!requested.length)
    throw new InvalidMandateError('A mandate needs at least one permission');
  const known = new Set<string>(MANDATE_PERMISSIONS);
  const unknown = requested.filter((p) => !known.has(p));
  if (unknown.length)
    throw new InvalidMandateError(`Unknown permission: ${unknown.join(', ')}`);
  // Filtered to known values just above.
  const list = MANDATE_PERMISSIONS.filter((p) => requested.includes(p));
  if (
    resolvedMode === 'research' &&
    list.some((p) => !RESEARCH_PERMISSIONS.includes(p))
  )
    throw new InvalidMandateError(
      'Starting or retiring paper runs needs a paper mandate',
    );
  return { mode: resolvedMode, permissions: list };
}

/** The mandate must end after now and within MAX_MANDATE_DAYS. */
export function checkExpiry(expiresAt: Date, now: Date): void {
  const ms = expiresAt.getTime() - now.getTime();
  if (!Number.isFinite(ms) || ms <= 0)
    throw new InvalidMandateError('The expiry must be in the future');
  if (ms > MAX_MANDATE_DAYS * DAY_MS)
    throw new InvalidMandateError(
      `A mandate lasts at most ${MAX_MANDATE_DAYS} days`,
    );
}

export function proposalExpiry(now: Date): Date {
  return new Date(now.getTime() + PROPOSAL_DAYS * DAY_MS);
}

/** 00:00 UTC of `now`'s day: budgets reset then. */
export function utcDayStart(now: Date): Date {
  return new Date(Math.floor(now.getTime() / DAY_MS) * DAY_MS);
}

/** What a job counts against the inference cap: its reported cost, else its reservation. */
export function chargedMicros(job: {
  costMicros: bigint | null;
  reservedMicros: bigint;
}): bigint {
  return job.costMicros ?? job.reservedMicros;
}

/** Everything the server knows when a job asks to run, read under the mandate's row lock. */
export interface JobCheck {
  now: Date;
  mandate: { status: MandateStatus; activeVersion: number | null } | null;
  /** The version the job was prepared under. */
  requestedVersion: number;
  terms: {
    permissions: readonly MandatePermission[];
    dailyInferenceMicros: bigint;
    dailyLossMicros: bigint;
    cadenceSeconds: number;
    maxConcurrent: number;
    expiresAt: Date;
  } | null;
  permission: MandatePermission;
  estimateMicros: bigint;
  /** Running jobs with a live lease. */
  running: number;
  inferenceTodayMicros: bigint;
  lossTodayMicros: bigint;
  /** The last start of a job with this permission, if any. */
  lastStartedAt: Date | null;
}

/** The first rule a job breaks, or null when it may run. Order matters: authority before budget. */
export function denyJob(c: JobCheck): MandateDenial | null {
  const authority = denyAuthority(c);
  if (authority) return authority;
  // denyAuthority returned null, so terms exist.
  const t = c.terms!;
  if (!t.permissions.includes(c.permission)) return 'permission';
  if (c.running >= t.maxConcurrent) return 'concurrency';
  if (
    c.lastStartedAt &&
    c.now.getTime() - c.lastStartedAt.getTime() < t.cadenceSeconds * 1000
  )
    return 'cadence';
  // A spent budget stops every job, including one with no estimate (0); the
  // last of it may still be reserved exactly.
  if (
    c.inferenceTodayMicros >= t.dailyInferenceMicros ||
    c.inferenceTodayMicros + c.estimateMicros > t.dailyInferenceMicros
  )
    return 'inference_budget';
  if (c.permission === 'start' && c.lossTodayMicros >= t.dailyLossMicros)
    return 'loss_budget';
  return null;
}

/** Whether the mandate still stands behind `requestedVersion`: owner-bound, approved, current and unexpired. */
export function denyAuthority(
  c: Pick<JobCheck, 'now' | 'mandate' | 'requestedVersion' | 'terms'>,
): MandateDenial | null {
  if (!c.mandate) return 'not_found';
  if (c.mandate.status === 'revoked') return 'revoked';
  if (c.mandate.status === 'pending' || c.mandate.activeVersion === null)
    return 'pending';
  if (c.mandate.activeVersion !== c.requestedVersion || !c.terms)
    return 'stale_version';
  if (c.terms.expiresAt.getTime() <= c.now.getTime()) return 'expired';
  return null;
}

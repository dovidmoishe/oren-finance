import type { ParamSchema, Params, RunLimitsDoc } from '../../types/strategies';
import type { StrategyRunProposal } from '../../types/strategy-drafts';
import { resolveParams, StrategyError } from './contract';
import { describeLimits, LimitsError, parseLimits } from './limits';

/**
 * A proposed change to a run's settings or limits, checked the same way the
 * tap that applies it will be: params within the version's bounds, limits
 * through the strict limits schema. Pure, so the chat tool and the Watcher
 * build proposals the same way. It changes nothing.
 */

/** Limit fields the agent may propose; allowed assets and the version stay as they are. */
export const PROPOSABLE_LIMITS = [
  'maxPositionPct',
  'maxOrderUsd',
  'maxDrawdownPct',
  'maxDailyLossPct',
  'maxCostPctPerYear',
  'maxRoundTripBps',
] as const;

/** A proposal that cannot be applied; the message is safe to show and to hand back to a model. */
export class InvalidProposalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidProposalError';
  }
}

export interface ProposalRun {
  id: string;
  name: string;
  assets: string[];
  params: Params;
  paramsSchema: ParamSchema;
  limits: RunLimitsDoc;
}

export interface ProposalChange {
  params: Params;
  limits: Partial<Record<(typeof PROPOSABLE_LIMITS)[number], number | null>>;
  reason: string;
}

/** Returns the proposal, or null when nothing would change. Throws `InvalidProposalError`. */
export function buildRunProposal(
  run: ProposalRun,
  change: ProposalChange,
): StrategyRunProposal | null {
  let nextParams: Params | null = null;
  const params: StrategyRunProposal['params'] = [];
  if (Object.keys(change.params).length) {
    let resolved: Params;
    try {
      resolved = resolveParams(
        run.paramsSchema,
        { ...run.params, ...change.params },
        run.assets,
      );
    } catch (e) {
      if (e instanceof StrategyError) throw new InvalidProposalError(e.message);
      throw e;
    }
    for (const [name, to] of Object.entries(resolved))
      if (to !== run.params[name])
        params.push({
          name,
          label: run.paramsSchema[name]?.label ?? name,
          from: run.params[name] ?? null,
          to,
        });
    if (params.length) nextParams = resolved;
  }

  let nextLimits: RunLimitsDoc | null = null;
  let limits: StrategyRunProposal['limits'] = null;
  if (Object.keys(change.limits).length) {
    let parsed: RunLimitsDoc;
    try {
      parsed = parseLimits({ ...run.limits, ...change.limits }, run.assets);
    } catch (e) {
      if (e instanceof LimitsError) throw new InvalidProposalError(e.message);
      throw e;
    }
    const from = describeLimits(run.limits);
    const to = describeLimits(parsed);
    if (to.some((line, i) => line !== from[i])) {
      nextLimits = parsed;
      limits = { from, to };
    }
  }
  const next = nextLimits;
  const limitChanges = next
    ? PROPOSABLE_LIMITS.filter((f) => next[f] !== run.limits[f]).map(
        (field) => ({ field, from: run.limits[field], to: next[field] }),
      )
    : [];
  if (!nextParams && !nextLimits) return null;
  return {
    runId: run.id,
    name: run.name,
    params,
    nextParams,
    limits,
    nextLimits,
    ...(next ? { limitChanges } : {}),
    reason: change.reason.slice(0, 300),
  };
}

/** The run changed a proposed setting or limit since the proposal was made; it needs a fresh look. */
export class StaleProposalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StaleProposalError';
  }
}

/**
 * The proposal's changes laid on the run as it is now: only the settings and
 * limits it proposed change, and each must still hold the value it had when
 * the proposal was made. Everything else the user changed since is kept.
 * Returns what to write; validation of the result is left to the writers.
 */
export function mergeProposal(
  current: { params: Params; limits: RunLimitsDoc },
  proposal: StrategyRunProposal,
): { params: Params | null; limits: RunLimitsDoc | null } {
  let params: Params | null = null;
  for (const c of proposal.params) {
    if (current.params[c.name] !== c.from)
      throw new StaleProposalError(
        `${c.label} has changed since this was proposed.`,
      );
    params = { ...(params ?? current.params), [c.name]: c.to };
  }
  let limits: RunLimitsDoc | null = null;
  if (proposal.nextLimits) {
    if (!proposal.limitChanges)
      throw new StaleProposalError('This proposal is out of date.');
    for (const c of proposal.limitChanges) {
      const field = c.field as (typeof PROPOSABLE_LIMITS)[number];
      if (
        !PROPOSABLE_LIMITS.includes(field) ||
        current.limits[field] !== c.from
      )
        throw new StaleProposalError(
          'Your limits have changed since this was proposed.',
        );
      limits = { ...(limits ?? current.limits), [field]: c.to };
    }
  }
  return { params, limits };
}

/** Param values from a model's tool input: `[{ name, value }]`, anything else ignored. */
export function paramsFromInput(value: unknown): Params {
  if (!Array.isArray(value)) return {};
  const out: Params = {};
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue;
    const { name, value: v } = item as { name?: unknown; value?: unknown };
    if (typeof name !== 'string' || !name.trim()) continue;
    if (typeof v === 'number' && Number.isFinite(v)) out[name.trim()] = v;
    else if (typeof v === 'string') out[name.trim()] = v.trim();
  }
  return out;
}

/** Limit values from a model's tool input; nulls and unknown fields are dropped. */
export function limitsFromInput(value: unknown): ProposalChange['limits'] {
  if (typeof value !== 'object' || value === null) return {};
  const out: ProposalChange['limits'] = {};
  for (const field of PROPOSABLE_LIMITS) {
    const v = (value as Record<string, unknown>)[field];
    if (typeof v === 'number' && Number.isFinite(v)) out[field] = v;
  }
  return out;
}

/**
 * The strategy contract: one interface for Oren's built-in strategies and the
 * ones the agent writes. A strategy is source code that defines `params` (what
 * a user may change, with bounds) and `evaluate(ctx, params, state)`, which
 * returns target weights, the checks behind them and the state to carry to
 * the next decision. It never sees a wallet, a limit or an order: the server
 * turns targets into orders inside the user's limits.
 */

import type {
  Check,
  Decision,
  ParamSchema,
  ParamSpec,
  ParamValue,
  Params,
  StrategyState,
} from '../../types/strategies';

export type {
  Check,
  Decision,
  ParamSchema,
  ParamSpec,
  ParamValue,
  Params,
  StrategyContext,
  StrategyState,
} from '../../types/strategies';

export class StrategyError extends Error {
  constructor(
    readonly code:
      | 'invalid_source'
      | 'invalid_schema'
      | 'invalid_params'
      | 'invalid_decision'
      | 'runtime_error'
      | 'over_budget',
    message: string,
  ) {
    super(message);
  }
}

const ID = /^[a-z][a-z0-9_]{0,39}$/;
const MAX_STATE_BYTES = 4096;
/** Every decision is kept for the replay gate and the run record, so each stays small. */
export const MAX_CHECKS = 24;
export const MAX_LABEL_CHARS = 160;
export const MAX_DECISION_CHARS = 16 * 1024;

export function validateSchema(raw: unknown): ParamSchema {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new StrategyError('invalid_schema', 'params must be an object');
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > 12)
    throw new StrategyError('invalid_schema', 'at most 12 params');
  for (const [name, spec] of entries) {
    const s = spec as Record<string, unknown>;
    const fail = (why: string) => {
      throw new StrategyError('invalid_schema', `param ${name}: ${why}`);
    };
    if (!ID.test(name)) fail('name must be snake_case');
    if (typeof s?.label !== 'string' || !s.label) fail('needs a label');
    // Unknown keys are refused: a bound the reader does not know is one it cannot enforce.
    const allowed: Record<string, string[]> = {
      integer: ['type', 'label', 'min', 'max', 'default', 'step'],
      number: ['type', 'label', 'min', 'max', 'default', 'step'],
      enum: ['type', 'label', 'options', 'default'],
      asset: ['type', 'label', 'default'],
    };
    const keys = allowed[s.type as string];
    if (!keys) fail(`unknown type ${String(s.type)}`);
    for (const k of Object.keys(s)) if (!keys.includes(k)) fail(`unknown ${k}`);
    if (s.type === 'integer' || s.type === 'number') {
      const { min, max } = s as { min: number; max: number };
      if (![min, max].every(Number.isFinite) || min > max)
        fail('min and max must be finite, min <= max');
      checkValue(name, s as ParamSpec, s.default as ParamValue, fail);
    } else if (s.type === 'enum') {
      const options = s.options as unknown[];
      if (
        !Array.isArray(options) ||
        !options.length ||
        !options.every((o) => typeof o === 'string') ||
        new Set(options).size !== options.length
      )
        fail('options must be distinct strings');
      checkValue(name, s as ParamSpec, s.default as ParamValue, fail);
    } else if (typeof s.default !== 'string' || !s.default) {
      fail('asset default must be a ticker');
    }
  }
  return raw as ParamSchema;
}

function checkValue(
  name: string,
  spec: ParamSpec,
  value: ParamValue,
  fail: (why: string) => never,
) {
  if (spec.type === 'integer' || spec.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value))
      fail('must be a number');
    if (spec.type === 'integer' && !Number.isInteger(value))
      fail('must be a whole number');
    if (value < spec.min || value > spec.max)
      fail(`must be between ${spec.min} and ${spec.max}`);
  } else if (spec.type === 'enum') {
    if (!spec.options.includes(value as string))
      fail(`must be one of ${spec.options.join(', ')}`);
  } else if (typeof value !== 'string' || !value) {
    fail('must be a ticker');
  }
  void name;
}

/** Fill defaults and refuse anything outside the schema's bounds. */
export function resolveParams(
  schema: ParamSchema,
  given: Params = {},
  universe?: string[],
): Params {
  for (const name of Object.keys(given))
    if (!(name in schema))
      throw new StrategyError('invalid_params', `unknown param ${name}`);
  const out: Params = {};
  for (const [name, spec] of Object.entries(schema)) {
    const value = given[name] ?? spec.default;
    checkValue(name, spec, value, (why) => {
      throw new StrategyError('invalid_params', `${name} ${why}`);
    });
    if (
      spec.type === 'asset' &&
      universe &&
      !universe.includes(value as string)
    )
      throw new StrategyError(
        'invalid_params',
        `${name} must be in the run's assets`,
      );
    out[name] = value;
  }
  return out;
}

/** Refuse a malformed decision instead of trading on it. */
export function validateDecision(raw: unknown, universe: string[]): Decision {
  const fail = (why: string): never => {
    throw new StrategyError('invalid_decision', why);
  };
  if (!raw || typeof raw !== 'object') fail('evaluate must return an object');
  const d = raw as Record<string, unknown>;
  for (const k of Object.keys(d))
    if (!['targets', 'checks', 'state'].includes(k)) fail(`unknown ${k}`);
  const targets = d.targets as Record<string, unknown>;
  if (!targets || typeof targets !== 'object' || Array.isArray(targets))
    fail('targets must be an object');
  let sum = 0;
  for (const [asset, w] of Object.entries(targets)) {
    if (!universe.includes(asset)) fail(`${asset} is not in the run's assets`);
    if (typeof w !== 'number' || !Number.isFinite(w) || w < 0 || w > 1)
      fail(`weight for ${asset} must be 0 to 1`);
    sum += w as number;
  }
  if (sum > 1 + 1e-9) fail('weights sum above 1');
  if (!Array.isArray(d.checks) || !d.checks.length)
    fail('every decision needs at least one check');
  if ((d.checks as unknown[]).length > MAX_CHECKS)
    fail(`at most ${MAX_CHECKS} checks`);
  const checks: Check[] = [];
  for (const c of d.checks as Record<string, unknown>[]) {
    if (!c || typeof c !== 'object' || Array.isArray(c))
      fail('check must be an object');
    const id = c.id;
    if (typeof id !== 'string' || !ID.test(id)) fail('check id invalid');
    for (const k of Object.keys(c))
      if (!['id', 'label', 'pass', 'value', 'threshold'].includes(k))
        fail(`check ${String(id)} has unknown ${k}`);
    if (typeof c.label !== 'string' || !c.label)
      fail(`check ${String(id)} needs a label`);
    if ((c.label as string).length > MAX_LABEL_CHARS)
      fail(`check ${String(id)} label over ${MAX_LABEL_CHARS} characters`);
    if (typeof c.pass !== 'boolean') fail(`check ${String(id)} needs pass`);
    for (const k of ['value', 'threshold'])
      if (c[k] !== null && !(typeof c[k] === 'number' && Number.isFinite(c[k])))
        fail(`check ${String(id)} ${k} must be a number or null`);
    checks.push({
      id: id as string,
      label: c.label as string,
      pass: c.pass as boolean,
      value: c.value as number | null,
      threshold: c.threshold as number | null,
    });
  }
  const state = d.state ?? null;
  if (state !== null && (typeof state !== 'object' || Array.isArray(state)))
    fail('state must be an object or null');
  if (JSON.stringify(state).length > MAX_STATE_BYTES)
    fail(`state over ${MAX_STATE_BYTES} bytes`);
  return {
    targets: targets as Record<string, number>,
    checks,
    state: state as StrategyState,
  };
}

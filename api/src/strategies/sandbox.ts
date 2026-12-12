import { createHash } from 'node:crypto';
import variant from '@jitl/quickjs-singlefile-cjs-release-sync';
import {
  newQuickJSWASMModuleFromVariant,
  type QuickJSRuntime,
} from 'quickjs-emscripten-core';
import {
  type Decision,
  type ParamSchema,
  type Params,
  type StrategyContext,
  type StrategyState,
  MAX_DECISION_CHARS,
  StrategyError,
  validateDecision,
  validateSchema,
} from './contract';

/**
 * Runs strategy source in QuickJS compiled to WebAssembly. The sandbox has no
 * network, files, timers, clock or randomness; its only input is the context
 * Oren passes in, and its only output is a decision as JSON. Every call runs
 * in a fresh context, so the only memory between decisions is the `state` the
 * strategy returns, which is recorded with the decision. Same source, same
 * inputs, same decision: in a backtest, on paper and live.
 */

const MEMORY_BYTES = 32 * 1024 * 1024;
const STACK_BYTES = 512 * 1024;
/** Interrupt polls per call, a deterministic CPU budget (QuickJS polls about every 10k operations). */
const MAX_POLLS = 2_000;
/** Wall-clock backstop for a call, in case polling is ever starved. */
const MAX_CALL_MS = 1_000;

/** Removes clocks and randomness, then adds the helpers every strategy may use. */
const PRELUDE = `
"use strict";
(() => {
  const RealDate = Date;
  function SafeDate(...args) {
    if (!args.length) throw new Error("Date needs a time: use ctx.at");
    return new RealDate(...args);
  }
  SafeDate.prototype = RealDate.prototype;
  SafeDate.UTC = RealDate.UTC;
  SafeDate.parse = RealDate.parse;
  const noClock = () => { throw new Error("Date.now is not available: use ctx.at"); };
  SafeDate.now = noClock;
  RealDate.now = noClock;
  // The prototype's constructor would otherwise hand back the real Date.
  Object.defineProperty(RealDate.prototype, "constructor", { value: SafeDate });
  globalThis.Date = SafeDate;
  Math.random = () => { throw new Error("Math.random is not available"); };
})();
/** Mean of the last n values, or null when there are fewer. */
function sma(values, n) {
  if (values.length < n) return null;
  let sum = 0;
  for (let i = values.length - n; i < values.length; i++) sum += values[i];
  return sum / n;
}
/** Mean of the n closes before the latest one, or null with too little history. */
function priorAverage(closes, n) {
  if (closes.length < n + 1) return null;
  let sum = 0;
  for (let i = closes.length - n - 1; i < closes.length - 1; i++) sum += closes[i];
  return sum / n;
}
/** "YYYY-MM" of a time in UTC. */
function utcMonth(at) {
  return new Date(at).toISOString().slice(0, 7);
}
`;

const RUNNER = `
Object.defineProperty(globalThis, "__run", {
  value: (input) => {
    const i = JSON.parse(input);
    if (!i.ctx.holders) {
      Object.defineProperty(i.ctx, "holders", {get() {
        throw new Error("Holder rules require at least 90 days of verified observations and research approval. Holder data is context only.");
      }});
    }
    return JSON.stringify(evaluate(i.ctx, i.params, i.state));
  },
  writable: false,
  configurable: false,
});
`;

export interface LoadedStrategy {
  /** sha256 of the source: a strategy version is its exact code. */
  hash: string;
  schema: ParamSchema;
  evaluate(
    ctx: StrategyContext,
    params: Params,
    state: StrategyState,
  ): Decision;
}

export class StrategySandbox {
  private constructor(private readonly runtime: QuickJSRuntime) {}

  static async create(): Promise<StrategySandbox> {
    // The single-file CommonJS build embeds the wasm, so it loads under Jest and the Nest build alike.
    const quickjs = await newQuickJSWASMModuleFromVariant(variant);
    const runtime = quickjs.newRuntime();
    runtime.setMemoryLimit(MEMORY_BYTES);
    runtime.setMaxStackSize(STACK_BYTES);
    return new StrategySandbox(runtime);
  }

  dispose() {
    this.runtime.dispose();
  }

  /** Compile the source once to read its params, and refuse it if anything is off. */
  load(source: string): LoadedStrategy {
    const raw = this.call(source, 'JSON.stringify(params)', 'invalid_source');
    const schema = validateSchema(JSON.parse(raw));
    const hash = createHash('sha256').update(source).digest('hex');
    return {
      hash,
      schema,
      evaluate: (ctx, params, state) => {
        const universe = Object.keys(ctx.closes);
        const out = this.call(
          source,
          `__run(${JSON.stringify(JSON.stringify({ ctx, params, state }))})`,
          'runtime_error',
        );
        if (out.length > MAX_DECISION_CHARS)
          throw new StrategyError(
            'invalid_decision',
            `decision over ${MAX_DECISION_CHARS / 1024} KB`,
          );
        return validateDecision(JSON.parse(out), universe);
      },
    };
  }

  private call(
    source: string,
    expression: string,
    code: 'invalid_source' | 'runtime_error',
  ): string {
    const vm = this.runtime.newContext();
    let polls = 0;
    const deadline = Date.now() + MAX_CALL_MS;
    let overBudget = false;
    this.runtime.setInterruptHandler(() => {
      polls++;
      overBudget = polls > MAX_POLLS || Date.now() > deadline;
      return overBudget;
    });
    try {
      for (const [name, text] of [
        ['prelude.js', PRELUDE],
        ['strategy.js', source],
        ['runner.js', RUNNER],
      ] as const) {
        const r = vm.evalCode(text, name);
        if (r.error) {
          const err = vm.dump(r.error) as { message?: string } | string;
          r.error.dispose();
          throw this.failure(overBudget, code, name, err);
        }
        r.value.dispose();
      }
      const r = vm.evalCode(expression, 'call.js');
      if (r.error) {
        const err = vm.dump(r.error) as { message?: string } | string;
        r.error.dispose();
        throw this.failure(overBudget, code, 'call', err);
      }
      const out = vm.dump(r.value) as unknown;
      r.value.dispose();
      if (typeof out !== 'string')
        throw new StrategyError(code, 'strategy returned nothing');
      return out;
    } finally {
      this.runtime.removeInterruptHandler();
      vm.dispose();
    }
  }

  private failure(
    overBudget: boolean,
    code: 'invalid_source' | 'runtime_error',
    where: string,
    err: { message?: string } | string,
  ) {
    if (overBudget)
      return new StrategyError('over_budget', `${where}: over the CPU budget`);
    const message = typeof err === 'string' ? err : (err?.message ?? 'error');
    return new StrategyError(code, `${where}: ${message}`);
  }
}

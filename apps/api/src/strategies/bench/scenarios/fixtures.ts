import type { StrategyContext } from '../../contract';

/**
 * Synthetic, deterministic price paths. No randomness or trigonometry, so the
 * same numbers come out on every engine. Prices round to cents.
 */

/** Synthetic decision time: Mon 2 Mar 2026, 15:00 UTC. */
export const AT = Date.UTC(2026, 2, 2, 15);

const cents = (v: number) => Math.round(v * 100) / 100;

/** n closes from `from` to `to` in equal steps. */
export function ramp(from: number, to: number, n: number): number[] {
  if (n === 1) return [cents(to)];
  return Array.from({ length: n }, (_, i) =>
    cents(from + ((to - from) * i) / (n - 1)),
  );
}

export const flat = (value: number, n: number) =>
  Array.from({ length: n }, () => value);

export function ctx(
  closes: Record<string, number[]>,
  at: number = AT,
): StrategyContext {
  const first = Object.values(closes)[0] ?? [];
  return { at, closes, indexCloses: first, breadthPct: null };
}

/** The contract as a model sees it, shared by every strategy prompt. */
export const CONTRACT = `Oren strategy contract (plain JavaScript, run in a sandbox):
- Define \`const params = { name: spec, ... }\`. A spec is one of
  { type: "integer" | "number", label, min, max, default, step? },
  { type: "enum", label, options: [strings], default },
  { type: "asset", label, default: "TICKER" }.
  Param names are snake_case. Unknown spec keys are refused.
- Define \`function evaluate(ctx, p, state)\` returning { targets, checks, state }.
  * ctx.at: decision time in ms since epoch. ctx.closes: { TICKER: [daily closes, oldest first] }.
    ctx.indexCloses: index closes. ctx.breadthPct: number or null.
  * p: the resolved params. state: what the previous decision returned, or null.
  * targets: { TICKER: weight }, each 0 to 1, summing to at most 1, only tickers in ctx.closes. Assets left out are held at 0 (cash).
  * checks: 1 to 24 of { id: snake_case string, label: string, value: number|null, threshold: number|null, pass: boolean }.
  * state: an object or null, under 4 KB.
- Helpers available: sma(values, n), priorAverage(closes, n) = mean of the n closes before the latest one (null with fewer than n+1 closes), utcMonth(at).
- No network, modules, files, timers, Date.now() or Math.random(). A CPU budget stops long loops.
Reply with the complete source in one \`\`\`js code block.`;

import type { Check, Decision } from '../../types/strategies';

/**
 * Plain-language explanations for everything a run does: what happened,
 * which rule caused it, and what would change it next. Every sentence is
 * built from recorded checks, limits and quotes, never from a model.
 */

const num = (v: number) =>
  Math.abs(v) >= 1000
    ? v.toLocaleString('en-US', { maximumFractionDigits: 0 })
    : Number(v.toFixed(2)).toString();

export const usd = (v: number) => {
  const digits = Math.abs(v) < 1000 && !Number.isInteger(v) ? 2 : 0;
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};

const pct = (w: number) => `${Math.round(w * 100)}%`;

/** A check with its reading, such as "QQQ above its 200-day average (650.99 vs 682.56)". */
export function checkLine(c: Check): string {
  return (
    c.label +
    (c.value !== null
      ? ` (${num(c.value)}${c.threshold !== null ? ` vs ${num(c.threshold)}` : ''})`
      : '')
  );
}

const list = (items: string[]) =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join('; ')} and ${items[items.length - 1]}`;

/** What a decision holds, in one sentence. */
export function describeTargets(targets: Record<string, number>): string {
  const held = Object.entries(targets).filter(([, w]) => w > 0);
  if (!held.length) return 'all cash';
  const total = held.reduce((s, [, w]) => s + w, 0);
  return `${held.map(([a, w]) => `${a} ${pct(w)}`).join(', ')}${total < 0.995 ? ', rest in cash' : ''}`;
}

/**
 * Why a decision differs from the previous one: the targets it moved to and
 * each check that flipped. Null when nothing changed, so a run only records
 * decisions worth reading (every decision stays in strategy_decisions).
 */
export function explainChange(
  previous: Pick<Decision, 'targets' | 'checks'> | null,
  next: Pick<Decision, 'targets' | 'checks'>,
): string | null {
  const before = new Map((previous?.checks ?? []).map((c) => [c.id, c]));
  const flipped = next.checks.filter((c) => {
    const b = before.get(c.id);
    return b !== undefined && b.pass !== c.pass;
  });
  const moved =
    !previous ||
    describeTargets(previous.targets) !== describeTargets(next.targets);
  if (!moved && !flipped.length) return null;
  const head = previous
    ? moved
      ? `Now targets ${describeTargets(next.targets)}, from ${describeTargets(previous.targets)}.`
      : `Still targets ${describeTargets(next.targets)}.`
    : `First decision: targets ${describeTargets(next.targets)}.`;
  const why = flipped.length
    ? ` Changed: ${list(flipped.map((c) => `${checkLine(c)} is ${c.pass ? 'now met' : 'no longer met'}`))}.`
    : '';
  const unmet = next.checks.filter((c) => !c.pass);
  const met = next.checks.filter((c) => c.pass);
  const rest =
    !flipped.length && previous === null
      ? ` ${met.length ? `Met: ${list(met.map(checkLine))}.` : ''}${unmet.length ? ` Not met: ${list(unmet.map(checkLine))}.` : ''}`
      : '';
  return (head + why + rest).replace(/\s+/g, ' ').trim();
}

/**
 * Where a run stands after its latest decision, changed or not: what it
 * targets and which of its checks are met, such as "Holding QQQ 100%. Met:
 * QQQ above its 200-day average (650.99 vs 612.40)." For days when nothing
 * moved, where `explainChange` records nothing.
 */
export function explainStanding(
  decision: Pick<Decision, 'targets' | 'checks'>,
): string {
  const met = decision.checks.filter((c) => c.pass);
  const unmet = decision.checks.filter((c) => !c.pass);
  return [
    `Holding ${describeTargets(decision.targets)}.`,
    met.length ? `Met: ${list(met.map(checkLine))}.` : '',
    unmet.length ? `Not met: ${list(unmet.map(checkLine))}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * What would change an asset's position next, from the checks behind the
 * decision: when it is held, the met conditions it depends on; when it is
 * not, the unmet ones.
 */
export function nextChange(
  asset: string,
  decision: Pick<Decision, 'targets' | 'checks'>,
): string {
  const held = (decision.targets[asset] ?? 0) > 0;
  const relevant = decision.checks.filter(
    (c) =>
      c.pass === held &&
      (c.label.includes(asset) || decision.checks.length <= 3),
  );
  const conditions = (
    relevant.length ? relevant : decision.checks.filter((c) => c.pass === held)
  ).map((c) => c.label);
  if (!conditions.length)
    return held
      ? `It sells ${asset} when the strategy's next decision drops it.`
      : `It buys ${asset} when the strategy's next decision includes it.`;
  return held
    ? `It sells if ${list(conditions)} stops being true.`
    : `It buys back once ${list(conditions)} ${conditions.length > 1 ? 'are' : 'is'} met.`;
}

export interface FillNote {
  side: 'buy' | 'sell';
  asset: string;
  usd: number;
  /** Tokens received or sold, in shares. */
  shares: number;
  /** Quoted round trip for a buy, in basis points. */
  roundTripBps?: number | null;
  /** Why it traded: the strategy's targets, or a stop at a limit. */
  cause: 'target' | 'limit';
  /** Set when a cap made the order smaller than the target asked. */
  cappedBy?: string;
}

export function explainFill(
  f: FillNote,
  decision: Pick<Decision, 'targets' | 'checks'> | null,
): string {
  const what = `${f.side === 'buy' ? 'Bought' : 'Sold'} ${num(f.shares)} ${f.asset} for ${usd(f.usd)}`;
  const spread =
    f.side === 'buy' && f.roundTripBps != null
      ? ` Quoted round trip ${(f.roundTripBps / 100).toFixed(2)}%.`
      : '';
  if (f.cause === 'limit') return `${what} to stop at a limit.${spread}`;
  const target = decision?.targets[f.asset] ?? 0;
  const reason = decision
    ? ` The strategy targets ${f.asset} at ${pct(target)}: ${
        list(
          decision.checks.filter((c) => c.pass === target > 0).map(checkLine),
        ) || 'its decision'
      }.`
    : '';
  const capped = f.cappedBy ? ` Smaller than the target: ${f.cappedBy}.` : '';
  const next = decision ? ` ${nextChange(f.asset, decision)}` : '';
  return `${what}.${reason}${capped}${spread}${next}`
    .replace(/\s+/g, ' ')
    .trim();
}

export function explainSkip(s: {
  side: 'buy' | 'sell';
  asset: string;
  usd: number;
  reason: string;
}): string {
  return `Skipped ${s.side === 'buy' ? 'buying' : 'selling'} ${usd(s.usd)} of ${s.asset}: ${s.reason}. It tries again at the next decision.`;
}

export function explainLimitStop(cause: string, sold: string[]): string {
  return `Stopped at a limit: ${cause}. ${sold.length ? `Sold ${list(sold)}; the money is in cash.` : 'It held only cash.'} It restarts only with new limits you approve.`;
}

/** The end-of-day line for a run. */
export function dailySummary(s: {
  day: string;
  equityUsd: number;
  previousUsd: number | null;
  startingUsd: number;
  weights: Record<string, number>;
  fills: number;
  skips: number;
}): string {
  const change =
    s.previousUsd && s.previousUsd > 0
      ? ` (${s.equityUsd >= s.previousUsd ? '+' : '−'}${Math.abs((100 * (s.equityUsd - s.previousUsd)) / s.previousUsd).toFixed(2)}% on the day)`
      : '';
  const trades =
    s.fills || s.skips
      ? ` ${s.fills} trade${s.fills === 1 ? '' : 's'}${s.skips ? `, ${s.skips} skipped` : ''}.`
      : ' No trades.';
  return `${s.day}: worth ${usd(s.equityUsd)}${change}, holding ${describeTargets(s.weights)}.${trades}`;
}

/**
 * A day with no trade: what is held, the checks behind the decision, the
 * checks that flipped since the last one, and what would change it next.
 * When the targets differ from the holdings by less than the rebalance band,
 * it says so instead of inventing a trade.
 */
export function explainHold(
  previous: Pick<Decision, 'checks'> | null,
  decision: Pick<Decision, 'targets' | 'checks'>,
  held: Record<string, number>,
  assets: string[],
  bandPct: number,
): string {
  const holding = Object.values(held).some((w) => w > 0.005);
  const head = holding ? `Held ${describeTargets(held)}.` : 'Stayed in cash.';
  const met = decision.checks.filter((c) => c.pass);
  const unmet = decision.checks.filter((c) => !c.pass);
  const why = `${met.length ? ` Met: ${list(met.map(checkLine))}.` : ''}${unmet.length ? ` Not met: ${list(unmet.map(checkLine))}.` : ''}`;
  const before = new Map((previous?.checks ?? []).map((c) => [c.id, c.pass]));
  const flipped = decision.checks.filter(
    (c) => before.has(c.id) && before.get(c.id) !== c.pass,
  );
  const changed = flipped.length
    ? ` Since the last session: ${list(flipped.map((c) => `${c.label} is ${c.pass ? 'now met' : 'no longer met'}`))}.`
    : '';
  const off = Object.keys({ ...held, ...decision.targets }).some(
    (a) => Math.abs((decision.targets[a] ?? 0) - (held[a] ?? 0)) > 0.005,
  );
  const band = off
    ? ` It targets ${describeTargets(decision.targets)}; the gap was under ${bandPct}% of the money, so it did not trade.`
    : '';
  const next = assets
    .slice(0, 3)
    .map((a) => ` ${nextChange(a, decision)}`)
    .filter((s, i, all) => all.indexOf(s) === i)
    .join('');
  return `${head}${why}${changed}${band}${next}`.replace(/\s+/g, ' ').trim();
}

import { commentaryTurn } from './optional-commentary';
import type { StrategyTestResult } from '../../types/strategies';
import type { AgentMessage, ChatModel } from '../agent-loop/types';
import { checkLine, describeTargets, nextChange, usd } from './explain';

/**
 * The plain summary at the end of a strategy test. A small model writes it
 * from facts Oren computed (the recorded plays, checks and numbers) and
 * nothing else. Every number it writes must appear in those facts: a simple
 * guard rejects any other number and asks once more, then falls back to a
 * template built from the same facts. With no model, the template is used.
 */

export const SUMMARY_PROMPT_VERSION = 'test-summary-v3';
/** The default small model on the gateway; a model picker can pass another. */
export const DEFAULT_SUMMARY_MODEL = 'gpt-5-mini';
/** Hard cap per request, enforced by the gateway. Two requests at most. */
export const SUMMARY_MAX_COST_USD = 0.01;
export const TEMPLATE_MODEL = 'template';

const round = (v: number, digits = 2) => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};
const pctChange = (end: number, start: number) =>
  start > 0 ? round((100 * (end - start)) / start) : 0;
const shortDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

export interface TestFacts {
  strategy: { name: string; summary: string };
  test: {
    kind: string;
    sessions: number;
    weeks: number;
    from: string;
    to: string;
    prices: string;
  };
  startingUsd: number;
  endUsd: number;
  changePct: number;
  buyAndHold: { assets: string[]; endUsd: number; changePct: number };
  differenceUsd: number;
  fills: number;
  skips: number;
  costUsd: number;
  roundTripPct: number;
  settings: Record<string, number | string>;
  days: { date: string; equityUsd: number; plays: string[] }[];
  /** What it actually held at the last close. */
  held: string;
  /** Set when a loss limit stopped the test early. */
  stoppedAtLimit: string | null;
  lastDecision: {
    /** What the rules aimed for; a skipped or capped buy can leave it short. */
    aimedFor: string;
    checks: string[];
    wouldChange: string[];
  } | null;
  warnings: string[];
}

/** Everything the summary may say, rounded the way the page shows it. */
export function testFacts(
  result: StrategyTestResult,
  strategy: { name: string; summary: string },
): TestFacts {
  const last = result.days[result.days.length - 1];
  const sources = [...new Set(result.sources.map((s) => s.source))];
  const roundTrips = Object.values(result.roundTripBps);
  return {
    strategy,
    test: {
      kind: 'test on past data, not a prediction',
      sessions: result.window.sessions,
      weeks: 2,
      from: shortDate(result.window.from),
      to: shortDate(result.window.to),
      prices: sources
        .map((s) => (s === 'coingecko' ? 'CoinGecko' : 'Tokens stock feed'))
        .join(' and '),
    },
    startingUsd: round(result.startingUsd),
    endUsd: round(result.endUsd),
    changePct: pctChange(result.endUsd, result.startingUsd),
    buyAndHold: {
      assets: result.assets,
      endUsd: round(result.buyAndHoldEndUsd),
      changePct: pctChange(result.buyAndHoldEndUsd, result.startingUsd),
    },
    differenceUsd: round(result.endUsd - result.buyAndHoldEndUsd),
    fills: result.fills,
    skips: result.skips,
    costUsd: round(result.costUsd),
    roundTripPct: round((roundTrips[0] ?? 0) / 100),
    settings: result.params,
    days: result.days.map((d) => ({
      date: shortDate(d.session),
      equityUsd: round(d.equityUsd),
      plays: d.plays.map((p) => p.explanation),
    })),
    held: describeTargets(result.endWeights),
    stoppedAtLimit: result.stop
      ? `on ${shortDate(result.stop.session)}: ${result.stop.cause}`
      : null,
    lastDecision: last.checks.length
      ? {
          aimedFor: describeTargets(last.targets),
          checks: last.checks.map(
            (c) => `${checkLine(c)}: ${c.pass ? 'met' : 'not met'}`,
          ),
          wouldChange: result.assets
            .slice(0, 3)
            .map((a) => nextChange(a, last)),
        }
      : null,
    warnings: result.warnings,
  };
}

const NUMBER = /\d[\d,]*(?:\.\d+)?/g;

/** Numbers written in a text, as values: "$10,023.45" is 10023.45, "-0.4%" is 0.4. */
export function numbersIn(text: string): { raw: string; value: number }[] {
  return [...text.matchAll(NUMBER)]
    .map((m) => m[0].replace(/,(?=\d{3}(\D|$))/g, '').replace(/,$/, ''))
    .map((raw) => ({ raw, value: Number(raw) }))
    .filter((n) => Number.isFinite(n.value));
}

/** Every number in the facts, from values and from the text of explanations. */
export function factNumbers(facts: unknown): number[] {
  const out: number[] = [];
  const walk = (v: unknown) => {
    if (typeof v === 'number' && Number.isFinite(v)) out.push(Math.abs(v));
    else if (typeof v === 'string')
      for (const n of numbersIn(v)) out.push(n.value);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(facts);
  return out;
}

/**
 * Numbers in the summary that no fact supports. A number is supported when
 * a fact rounds to it at the precision it is written with, so "0.4%" is
 * fine for 0.42 but "10,000" is not for 10,023. A whole number may round
 * only an amount of 1,000 or more.
 */
export function unsupportedNumbers(summary: string, facts: unknown): string[] {
  const known = factNumbers(facts);
  return numbersIn(summary)
    .filter(({ raw, value }) => {
      const digits = raw.includes('.') ? raw.split('.')[1].length : 0;
      return !known.some(
        (k) =>
          round(k, digits) === round(value, digits) &&
          // A whole number stands for a fraction only for dollar-sized amounts ("$9,201"), never "14" for 14.43 shares.
          (digits > 0 || Number.isInteger(k) || k >= 1000),
      );
    })
    .map((n) => n.raw);
}

/** The summary built from the facts alone, for when no model is set up or its answers fail the guard. */
export function templateSummary(f: TestFacts): string {
  const trades =
    f.fills === 0
      ? 'It made no trades'
      : `It made ${f.fills} trade${f.fills === 1 ? '' : 's'}${f.skips ? ` and skipped ${f.skips}` : ''}, paying ${usd(f.costUsd)} in trading costs`;
  const ended = `${usd(f.endUsd)} from ${usd(f.startingUsd)}`;
  const hold = `Buying ${f.buyAndHold.assets.join(', ')} at the first close and holding would have ended at ${usd(f.buyAndHold.endUsd)}`;
  const stopped = f.stoppedAtLimit
    ? ` It stopped at a loss limit ${f.stoppedAtLimit}, and held cash after that.`
    : '';
  const aimed =
    f.lastDecision && f.lastDecision.aimedFor !== f.held
      ? `; the rules aimed for ${f.lastDecision.aimedFor}`
      : '';
  const latest = f.lastDecision
    ? ` On the last day it held ${f.held}${aimed}: ${f.lastDecision.checks.join('; ')}. ${f.lastDecision.wouldChange.join(' ')}`
    : ` On the last day it held ${f.held}.`;
  return (
    `This is a test of ${f.strategy.name} on ${f.test.sessions} sessions of past prices (${f.test.from} to ${f.test.to}, ${f.test.prices}), not a prediction. ` +
    `${trades}, and ended at ${ended}. ${hold}.${stopped}${latest}`
  )
    .replace(/\s+/g, ' ')
    .trim();
}

const SYSTEM = `You write a short summary of a strategy test for someone who is not a trader.

The facts are a JSON object Oren computed: a rules-based strategy was run on paper money over a window of past daily closes, given in the facts. You explain; you do not judge or predict.

Write 3 to 5 plain sentences, under 120 words, no headings, no lists:
1. Say it is a test on past data over the facts' dates, not a prediction.
2. What the rules did and why, using the recorded checks and fill counts.
3. What would have changed a decision, from the checks' values and thresholds.
4. How it compared with simply buying and holding the same assets.

Rules:
- Use only numbers that appear in the facts, written the same way or rounded. Never compute new numbers (no differences, ratios or percentages that are not in the facts) and never invent prices, dates or indicators.
- No advice, no forecasts, no claims about future returns, no praise or blame.
- "held" is what the test actually held at the end; "aimedFor" is what the rules wanted. Never describe aimedFor as a holding.
- If stoppedAtLimit is set, say the test stopped at the user's loss limit and held cash after.
- Prefer words over numbers when a number is not needed.`;

export interface SummaryOutcome {
  text: string;
  /** The model that wrote it (`cencori/gpt-5-mini`), or `template`. */
  model: string;
  /** Gateway cost of the attempts, in USD; null when unknown. */
  costUsd: number | null;
  /** Why the template was used, when it was. */
  fallback: string | null;
}

/** Never send user-authored metadata, settings or the daily ledger. */
function summaryEvidence(facts: TestFacts) {
  return {
    test: facts.test,
    startingUsd: facts.startingUsd,
    endUsd: facts.endUsd,
    changePct: facts.changePct,
    buyAndHold: facts.buyAndHold,
    differenceUsd: facts.differenceUsd,
    fills: facts.fills,
    skips: facts.skips,
    costUsd: facts.costUsd,
    roundTripPct: facts.roundTripPct,
    held: facts.held,
    stoppedAtLimit: facts.stoppedAtLimit,
    lastDecision: facts.lastDecision,
  };
}

/** Asks the model for the summary, checks its numbers, retries once, then falls back to the template. */
export async function summarizeTest(
  facts: TestFacts,
  model: ChatModel | null,
  options: { maxCostUsd?: number } = {},
): Promise<SummaryOutcome> {
  const template = (fallback: string, costUsd: number | null = 0) => ({
    text: templateSummary(facts),
    model: TEMPLATE_MODEL,
    costUsd,
    fallback,
  });
  if (!model) return template('no model gateway is configured');
  let cost: number | null = 0;
  const evidence = summaryEvidence(facts);
  const messages: AgentMessage[] = [
    { role: 'user', content: JSON.stringify(evidence) },
  ];
  let why = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    let text: string;
    try {
      const res = await commentaryTurn(model, {
        system: SYSTEM,
        messages,
        tools: [],
        maxOutputTokens: 2000,
        reasoningEffort: 'minimal',
        maxCostUsd: options.maxCostUsd ?? SUMMARY_MAX_COST_USD,
      });
      cost =
        cost === null || res.usage.costUsd === null
          ? null
          : cost + res.usage.costUsd;
      text = res.message.content.trim();
    } catch (e) {
      return template(
        `the model call failed (${e instanceof Error ? e.name : 'error'})`,
        cost,
      );
    }
    if (!text) {
      why = 'the model returned no text';
      continue;
    }
    const bad = unsupportedNumbers(text, evidence);
    if (!bad.length)
      return { text, model: model.id, costUsd: cost, fallback: null };
    why = `numbers not in the facts: ${bad.join(', ')}`;
    messages.push(
      { role: 'assistant', content: text },
      {
        role: 'user',
        content: `These numbers are not in the facts: ${bad.join(', ')}. Rewrite the summary using only numbers from the facts, or words instead.`,
      },
    );
  }
  return template(why, cost);
}

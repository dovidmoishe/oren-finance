import { createHash } from 'node:crypto';
import type { GateReport, RulesCard } from '../../types/strategies';
import { MARKET_SWITCH } from './builtin';
import { resolveParams, StrategyError } from './contract';
import { formatReport, rulesCard } from './report';
import type { StrategySandbox } from './sandbox';

/**
 * The agent's strategy-writing tool. From a user's thesis, a model writes a
 * strategy in the sandbox contract; Oren compiles it and runs the gates, and
 * any failure goes back to the model as feedback until it passes or runs out
 * of attempts. The model never sees a wallet or a limit, and nothing it
 * writes runs on money until the user approves the card and a paper run.
 *
 * The model is behind `StrategyModel`, so any provider can write strategies
 * and the same loop benchmarks them: first-try pass rate, attempts, tokens.
 */

export interface ModelMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ModelReply {
  text: string;
  inputTokens?: number;
  outputTokens?: number;
}

/** Any chat model. Adapters live in `models.ts`. */
export interface StrategyModel {
  /** Provider and model, such as `openai/gpt-5.5`. Recorded with every version it writes. */
  id: string;
  complete(messages: ModelMessage[]): Promise<ModelReply>;
}

export type GateRunner = (
  source: string,
  variantsTried: number,
) => Promise<GateReport>;

export interface DraftRequest {
  thesis: string;
  /** The run's assets. QQQ is also the market index. */
  assets: string[];
  /** Default 4. */
  maxAttempts?: number;
  /** Round-trip cost per asset in basis points, told to the author. */
  roundTripBps?: Record<string, number>;
}

export interface DraftAttempt {
  attempt: number;
  ms: number;
  inputTokens: number | null;
  outputTokens: number | null;
  /** sha256 of the source, when there was any. */
  hash: string | null;
  failure: { stage: 'reply' | 'loads' | 'gates'; message: string } | null;
  report: GateReport | null;
}

export interface DraftResult {
  model: string;
  thesis: string;
  assets: string[];
  ok: boolean;
  /** The model said the thesis needs something Oren cannot give a strategy. */
  refusal: string | null;
  attempts: DraftAttempt[];
  name: string | null;
  summary: string | null;
  source: string | null;
  report: GateReport | null;
  card: RulesCard | null;
}

export const AUTHOR_PROMPT_VERSION = 'author-v2';

/** The contract, data, helpers, rules and gates: shared by the text and tool-using authors. */
export function strategyContractPrompt(): string {
  return `You write trading strategies for Oren. A user describes what they want; you write it as a strategy in a fixed JavaScript contract. Oren runs the same code in backtests, on paper and live, and turns its target weights into orders inside the user's limits. You never see wallets, limits or orders.

CONTRACT
1. \`const params = { ... }\`: what the user may change, at most 12. Each key is snake_case. Each value has exactly these keys:
   - {type: "integer" | "number", label, min, max, default, step?}
   - {type: "enum", label, options: [strings], default}
   - {type: "asset", label, default}  (default must be one of the run's assets)
   label is plain English a user reads, such as "Average length in trading days". No other keys.
   Every value inside the bounds will be backtested and must work, so keep bounds sensible.
2. \`function evaluate(ctx, p, state)\` returns exactly {targets, checks, state}:
   - targets: {TICKER: weight}, each 0 to 1, summing to at most 1. Only the run's assets. Assets left out are sold; {} is all cash.
   - checks: at least one {id, label, value, threshold, pass}. id is snake_case; label is the condition in plain English ("TSLA above its 50-day average"); value and threshold are numbers or null; pass is a boolean. Every condition that decided the targets must be a check, and its label must match what the code tests. Users read these as the reason for every trade.
   - state: a JSON object under 4 KB, or null. It is the only memory between decisions: globals reset on every call.

CONTEXT (the only data that exists)
- ctx.at: decision time in ms. Decisions happen once per trading day, in the regular session.
- ctx.closes: {TICKER: [daily closes, oldest first]}, completed sessions only, up to 300. An asset can have fewer closes than you need (young listing) or none: hold cash in it, never throw.
- ctx.indexCloses: QQQ daily closes, same shape.
- ctx.breadthPct: share (0-100) of the run's assets whose latest close is at or above their prior 20-day mean, or null.
Holder data is context only. For holder or whale rules return CANNOT and explain that verified history and research approval are required.
There is no intraday data, volume, news, earnings, fundamentals, options, quotes, holdings or cash balance.

HELPERS (already defined)
- sma(values, n): mean of the last n values, or null if fewer.
- priorAverage(closes, n): mean of the n closes before the latest, or null.
- utcMonth(at): "YYYY-MM".

RULES
- No Date.now(), no new Date() without an argument, no Math.random(), fetch, require, import, process or timers: they throw. Use ctx.at for time.
- Plain JavaScript (ES2020), no modules. Under 32 KB.
- Trading costs real money: every buy and sell pays spread and fees (the run's round-trip cost per asset is given with the thesis). There is no cap on how often you trade, but trading costs must stay under the budget (3% of the money a year unless stated) at EVERY allowed param setting. Trade as often as the idea needs and no more: each trade must be worth its cost. Bands, confirmation and minimum holding periods cut wasted round trips.
- No leverage and no shorting: weights are 0 to 1.

GATES your code must pass: it loads; every decision replays exactly from its context and state; every param at its minimum, middle and maximum runs with valid decisions within the trading-cost budget; a backtest since 2000 next to buy-and-hold.

EXAMPLE, Oren's built-in market switch:
\`\`\`js
${MARKET_SWITCH.trim()}
\`\`\``;
}

export function authorSystemPrompt(): string {
  return `${strategyContractPrompt()}

If the request needs data or actions that do not exist here (news, earnings, intraday moves, sentiment, options, shorting, leverage), do not write code. Reply with one line: "CANNOT: <what is missing, in one sentence>".

REPLY FORMAT, exactly:
NAME: <2 to 5 words>
SUMMARY: <two plain sentences: what it holds and when, and its main trade-off. No return or performance claims.>
\`\`\`js
<the strategy source>
\`\`\``;
}

/** The cost line given with every thesis, so the author can weigh each trade. */
export function costNote(
  assets: string[],
  roundTripBps?: Record<string, number>,
  budgetPct = 3,
): string {
  const known = assets.filter((a) => roundTripBps?.[a] !== undefined);
  if (!known.length)
    return `Trading-cost budget: ${budgetPct}% of the money a year.`;
  const values = [...new Set(known.map((a) => roundTripBps![a]))];
  const costs =
    values.length === 1
      ? `${(values[0] / 100).toFixed(2)}% per round trip (buy then sell) for every asset`
      : known
          .map((a) => `${a} ${(roundTripBps![a] / 100).toFixed(2)}%`)
          .join(', ') + ' per round trip';
  return `Trading costs: ${costs}. Budget: ${budgetPct}% of the money a year at every allowed setting.`;
}

export function parseReply(
  text: string,
):
  | { kind: 'refusal'; reason: string }
  | { kind: 'draft'; name: string; summary: string; source: string }
  | { kind: 'invalid'; why: string } {
  const refusal = /^\s*CANNOT:\s*(.+)$/im.exec(text);
  const code = /```(?:js|javascript)?\s*\n([\s\S]*?)```/i.exec(text);
  if (refusal && !code) return { kind: 'refusal', reason: refusal[1].trim() };
  if (!code)
    return { kind: 'invalid', why: 'no ```js code block in the reply' };
  const name = /^\s*NAME:\s*(.+)$/im.exec(text)?.[1].trim();
  const summary = /^\s*SUMMARY:\s*(.+)$/im.exec(text)?.[1].trim();
  if (!name || !summary)
    return { kind: 'invalid', why: 'the reply needs NAME: and SUMMARY: lines' };
  return { kind: 'draft', name, summary, source: code[1].trim() + '\n' };
}

export async function draftStrategy(
  model: StrategyModel,
  sandbox: StrategySandbox,
  gates: GateRunner,
  request: DraftRequest,
): Promise<DraftResult> {
  const assets = request.assets.map((a) => a.toUpperCase());
  const result: DraftResult = {
    model: model.id,
    thesis: request.thesis,
    assets,
    ok: false,
    refusal: null,
    attempts: [],
    name: null,
    summary: null,
    source: null,
    report: null,
    card: null,
  };
  const messages: ModelMessage[] = [
    { role: 'system', content: authorSystemPrompt() },
    {
      role: 'user',
      content: `Thesis: ${request.thesis.trim()}\nRun assets: ${assets.join(', ')}. QQQ is also the market index.\n${costNote(assets, request.roundTripBps)}`,
    },
  ];
  const max = request.maxAttempts ?? 4;
  for (let attempt = 1; attempt <= max; attempt++) {
    const started = Date.now();
    const reply = await model.complete(messages);
    const a: DraftAttempt = {
      attempt,
      ms: 0,
      inputTokens: reply.inputTokens ?? null,
      outputTokens: reply.outputTokens ?? null,
      hash: null,
      failure: null,
      report: null,
    };
    result.attempts.push(a);
    messages.push({ role: 'assistant', content: reply.text });
    const parsed = parseReply(reply.text);
    let feedback: string;
    if (parsed.kind === 'refusal') {
      result.refusal = parsed.reason;
      a.ms = Date.now() - started;
      return result;
    } else if (parsed.kind === 'invalid') {
      a.failure = { stage: 'reply', message: parsed.why };
      feedback = `Your reply could not be used: ${parsed.why}. Reply in the exact format.`;
    } else {
      a.hash = createHash('sha256').update(parsed.source).digest('hex');
      let loadError: string | null = null;
      try {
        const loaded = sandbox.load(parsed.source);
        resolveParams(loaded.schema, {}, assets);
      } catch (e) {
        loadError =
          e instanceof StrategyError ? `${e.code}: ${e.message}` : String(e);
      }
      if (loadError) {
        a.failure = { stage: 'loads', message: loadError };
        feedback = `The strategy did not load: ${loadError}. Fix it and reply in the same format.`;
      } else {
        const report = await gates(parsed.source, attempt);
        a.report = report;
        result.name = parsed.name;
        result.summary = parsed.summary;
        result.source = parsed.source;
        result.report = report;
        if (report.passed) {
          result.ok = true;
          const loaded = sandbox.load(parsed.source);
          result.card = rulesCard({
            name: parsed.name,
            summary: parsed.summary,
            schema: loaded.schema,
            params: report.defaults ?? {},
            checks: report.latest?.checks ?? [],
            report,
          });
          a.ms = Date.now() - started;
          return result;
        }
        const failed = report.gates.filter((g) => !g.pass);
        a.failure = {
          stage: 'gates',
          message: failed.map((g) => `${g.id}: ${g.summary}`).join(' '),
        };
        feedback = `The strategy failed the gates. Report:\n${formatReport(report)}\n\nFix what failed without changing the idea, and reply in the same format.`;
      }
    }
    a.ms = Date.now() - started;
    messages.push({ role: 'user', content: feedback });
  }
  return result;
}

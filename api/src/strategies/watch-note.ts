import type { ParamSchema } from '../../types/strategies';
import type { StrategyRunProposal } from '../../types/strategy-drafts';
import type { AgentMessage, ChatModel, ToolSpec } from '../agent-loop/types';
import { describeLimits } from './limits';
import {
  buildRunProposal,
  InvalidProposalError,
  limitsFromInput,
  paramsFromInput,
  PROPOSABLE_LIMITS,
  type ProposalRun,
} from './run-proposal';
import { TEMPLATE_MODEL, unsupportedNumbers } from './strategy-test-summary';
import type { Finding } from './watch';

/**
 * The agent's part of a watch (docs/strategy-templates.md, section 10). For a
 * new finding, a model reads the facts and answers through one tool: a short
 * note for the user and, when it helps, a change to settings or limits. The
 * note may use only numbers from the facts; the change goes through the same
 * checks as the tap that applies it. Anything that fails falls back to the
 * template note with no change. The agent never applies anything.
 */

export const WATCH_PROMPT_VERSION = 'watch-note-v1';
/** Hard cap per request, enforced by the gateway, enough for the largest model the user can pick. Two requests at most. */
export const WATCH_MAX_COST_USD = 0.1;
const MAX_NOTE_CHARS = 600;

export interface WatchFacts {
  strategy: { name: string; summary: string };
  finding: { kind: string; facts: Finding['facts']; templateNote: string };
  settings: {
    name: string;
    label: string;
    value: number | string | null;
    min?: number;
    max?: number;
    options?: string[];
  }[];
  limits: string[];
  /** The latest decision's checks, as plain readings. */
  latestChecks: string[];
}

export interface WatchNote {
  text: string;
  model: string;
  proposal: StrategyRunProposal | null;
  /** Why the template was used, or why a proposed change was dropped. */
  fallback: string | null;
}

const SYSTEM = `You watch one of the user's paper trading runs for Oren. A deterministic check found something that needs the user's attention; the facts are in the user message as JSON.

Answer by calling review_run once:
- note: two or three plain sentences for the user. Say what the finding means for this run and what the user could do. Use only numbers that appear in the facts, or words instead. No predictions, no promises about returns, no hype.
- change: only when a change to the run's settings or limits would clearly help with this finding. Settings must stay within their min, max or options. Give the reason in one plain sentence. Otherwise leave every field null.

Rules for changes:
- Never propose a looser loss limit (maxDrawdownPct or maxDailyLossPct higher, or the one-day limit removed). You may say the user can change it themselves.
- Prefer one small change over several.
- A run that waits in cash because its check is not met is doing what its rules say; only suggest a setting change if the facts show the rule no longer fits.`;

function tool(): ToolSpec {
  return {
    name: 'review_run',
    description:
      'Your note for the user and an optional change for them to apply with a tap.',
    parameters: {
      type: 'object',
      properties: {
        note: { type: 'string' },
        params: {
          type: ['array', 'null'],
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              value: { type: ['string', 'number'] },
            },
            required: ['name', 'value'],
            additionalProperties: false,
          },
        },
        limits: {
          type: ['object', 'null'],
          properties: Object.fromEntries(
            PROPOSABLE_LIMITS.map((f) => [f, { type: ['number', 'null'] }]),
          ),
          required: [...PROPOSABLE_LIMITS],
          additionalProperties: false,
        },
        reason: { type: ['string', 'null'] },
      },
      required: ['note', 'params', 'limits', 'reason'],
      additionalProperties: false,
    },
  };
}

export function settingsFacts(
  schema: ParamSchema,
  values: Record<string, number | string>,
): WatchFacts['settings'] {
  return Object.entries(schema).map(([name, spec]) => ({
    name,
    label: spec.label,
    value: values[name] ?? null,
    ...(spec.type === 'integer' || spec.type === 'number'
      ? { min: spec.min, max: spec.max }
      : {}),
    ...(spec.type === 'enum' ? { options: spec.options } : {}),
  }));
}

export function watchFacts(
  finding: Finding,
  run: ProposalRun & { summary: string },
  latestChecks: string[],
): WatchFacts {
  return {
    strategy: { name: run.name, summary: run.summary },
    finding: {
      kind: finding.kind,
      facts: finding.facts,
      templateNote: finding.note,
    },
    settings: settingsFacts(run.paramsSchema, run.params),
    limits: describeLimits(run.limits),
    latestChecks,
  };
}

/** True when a change would loosen a loss limit, which the agent may not propose. */
export function loosensLoss(
  proposal: StrategyRunProposal,
  run: ProposalRun,
): boolean {
  const next = proposal.nextLimits;
  if (!next) return false;
  if (next.maxDrawdownPct > run.limits.maxDrawdownPct) return true;
  const before = run.limits.maxDailyLossPct;
  const after = next.maxDailyLossPct;
  if (before !== null && (after === null || after > before)) return true;
  return false;
}

interface ReviewInput {
  note?: unknown;
  params?: unknown;
  limits?: unknown;
  reason?: unknown;
}

function parseCall(args: string): ReviewInput | null {
  try {
    const parsed: unknown = JSON.parse(args);
    return typeof parsed === 'object' && parsed !== null ? parsed : null;
  } catch {
    // Malformed arguments count as a failed answer; the caller retries or uses the template.
    return null;
  }
}

/** Asks the model for the note and change, checks both, retries once, then falls back to the template. */
export async function writeWatchNote(
  finding: Finding,
  run: ProposalRun & { summary: string },
  latestChecks: string[],
  model: ChatModel | null,
  options: { endUserId?: string; traceId?: string } = {},
): Promise<WatchNote> {
  const template = (fallback: string): WatchNote => ({
    text: finding.note,
    model: TEMPLATE_MODEL,
    proposal: null,
    fallback,
  });
  if (!model) return template('no model gateway is configured');
  const facts = watchFacts(finding, run, latestChecks);
  const messages: AgentMessage[] = [
    { role: 'user', content: JSON.stringify(facts) },
  ];
  let why = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    let input: ReviewInput | null = null;
    let callId = '';
    let args = '';
    try {
      const res = await model.turn({
        system: SYSTEM,
        messages,
        tools: [tool()],
        toolChoice: { name: 'review_run' },
        maxOutputTokens: 2000,
        reasoningEffort: 'low',
        maxCostUsd: WATCH_MAX_COST_USD,
        endUserId: options.endUserId,
        traceId: options.traceId,
      });
      const call = res.message.toolCalls?.find((c) => c.name === 'review_run');
      if (call) {
        callId = call.id;
        args = call.arguments;
        input = parseCall(call.arguments);
      }
    } catch (e) {
      return template(
        `the model call failed (${e instanceof Error ? e.name : 'error'})`,
      );
    }
    const note = typeof input?.note === 'string' ? input.note.trim() : '';
    if (!input || !note) {
      why = 'the model gave no note';
      continue;
    }
    const problems: string[] = [];
    const bad = unsupportedNumbers(note, facts);
    if (bad.length)
      problems.push(`These numbers are not in the facts: ${bad.join(', ')}.`);
    if (note.length > MAX_NOTE_CHARS)
      problems.push(`Keep the note under ${MAX_NOTE_CHARS} characters.`);

    let proposal: StrategyRunProposal | null = null;
    try {
      proposal = buildRunProposal(run, {
        params: paramsFromInput(input.params),
        limits: limitsFromInput(input.limits),
        reason: typeof input.reason === 'string' ? input.reason : note,
      });
    } catch (e) {
      if (!(e instanceof InvalidProposalError)) throw e;
      problems.push(`The change cannot be applied: ${e.message}`);
    }
    if (proposal && loosensLoss(proposal, run))
      problems.push('Do not propose a looser loss limit.');

    if (!problems.length)
      return { text: note, model: model.id, proposal, fallback: null };
    why = problems.join(' ');
    messages.push(
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: callId, name: 'review_run', arguments: args }],
      },
      {
        role: 'tool',
        toolCallId: callId,
        name: 'review_run',
        isError: true,
        content: `${why} Call review_run again.`,
      },
    );
  }
  return template(why);
}

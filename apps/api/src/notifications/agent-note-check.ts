import type { DebriefAgent } from '../../types/agent-debrief';
import { unsupportedNumbers } from '../strategies/strategy-test-summary';

export const MAX_AGENT_NOTE_CHARS = 480;

/** Everything the agent may say, and nothing else: the recorded facts. */
export function agentNoteFacts(agent: DebriefAgent) {
  return {
    name: agent.name,
    mode: agent.mode,
    status: agent.status,
    holdReasons: agent.holdReasons,
    actions: agent.actions.map((action) => action.text),
    moreActions: agent.omitted,
    quietDecision: agent.quiet,
    thingsWaitingOnTheUser: agent.openFindings,
  };
}

/** Claims an agent's note may never make, whatever the facts say. */
const FORBIDDEN = [
  /\bguarantee/i,
  /\b(?:will|should|is going to|are going to)\s+(?:rise|fall|go up|go down|rally|recover|bounce|pay off|outperform)/i,
  /\b(?:profit|profitable|returns?|gains?|outperform\w*|beat(?:ing)? the market)\b/i,
  /\byou should\b/i,
  /\b(?:recommend|advice)\b/i,
];

/** Links and markup never belong in a note; the facts are JSON, so no exemption. */
const NEVER = [/https?:\/\//i, /[*_`#>[\]]/];

/** Words in capitals that are plain English, not tickers. */
const PLAIN_CAPS = new Set(['I', 'OK', 'US', 'USD', 'AM', 'PM', 'ET']);

const TRADE_WORDS =
  /\b(?:bought|buy|buying|sold|sell|selling|trade[ds]?|position)\b/i;

/**
 * Why the note can't be sent, or null when it can. A note passes only if every
 * number and ticker in it is in the agent's recorded facts, it makes no return,
 * prediction or advice claim, and a paper agent says so when it talks trades.
 */
export function agentNoteProblem(
  note: string,
  agent: DebriefAgent,
): string | null {
  const text = note.trim();
  if (!text) return 'empty';
  if (text.length > MAX_AGENT_NOTE_CHARS) return 'too long';
  const facts = agentNoteFacts(agent);
  const factText = JSON.stringify(facts);
  const unsupported = unsupportedNumbers(text, facts);
  if (unsupported.length)
    return `unsupported numbers: ${unsupported.join(', ')}`;
  const tickers = [...text.matchAll(/\b[A-Z][A-Z.]{1,5}\b/g)]
    .map((m) => m[0].replace(/\.$/, ''))
    .filter((word) => !PLAIN_CAPS.has(word) && !factText.includes(word));
  if (tickers.length) return `unknown tickers: ${tickers.join(', ')}`;
  const claim = FORBIDDEN.find(
    (pattern) => pattern.test(text) && !pattern.test(factText),
  );
  if (claim) return 'forbidden claim';
  if (NEVER.some((pattern) => pattern.test(text))) return 'markup or link';
  if (
    agent.mode === 'paper' &&
    TRADE_WORDS.test(text) &&
    !/\bpaper\b/i.test(text)
  )
    return 'paper trade not called paper';
  return null;
}

import type {
  AgentArtifact,
  AgentDisplayMessage,
  AgentMessage,
  AgentToolActivity,
  AgentToolStatus,
} from '../../types/agent';
import type { AgentMessage as LoopMessage } from '../agent-loop/types';

/**
 * The user's message from a turn that never got its answer, when the same
 * text is sent again to the same agent (or again untagged), so a retry
 * answers it instead of saving it twice. A different tag is a new question.
 */
export function findUnansweredUser(
  messages: AgentMessage[],
  content: string,
  agentId?: string,
): AgentMessage | undefined {
  const lastAssistantIndex = messages.findLastIndex(
    (message) => message.role === 'assistant',
  );
  return messages
    .slice(lastAssistantIndex + 1)
    .findLast(
      (message) =>
        message.role === 'user' &&
        message.content === content &&
        message.agent?.id === agentId,
    );
}

/** Stored thread history as chat messages: user and assistant text, as before. */
export function historyToMessages(messages: AgentMessage[]): LoopMessage[] {
  return messages.flatMap((message): LoopMessage[] =>
    message.role === 'user' || message.role === 'assistant'
      ? [{ role: message.role, content: message.content }]
      : [],
  );
}

export function toDisplayMessage(
  message: AgentMessage,
  activities?: AgentToolActivity[],
  artifacts?: AgentArtifact[],
): AgentDisplayMessage {
  return {
    id: message.id,
    role: message.role === 'assistant' ? 'assistant' : 'user',
    content: message.content,
    createdAt: message.createdAt,
    activities: activities?.length
      ? activities.map((item) => ({ ...item }))
      : undefined,
    artifacts: artifacts?.length ? artifacts : undefined,
    model: message.role === 'assistant' ? message.model : undefined,
    ...(message.agent ? { agent: message.agent } : {}),
  };
}

/** `registryArtifact` rebuilds cards for registry tools (such as strategy drafts) before the built-in mapping. */
export function toDisplayHistory(
  messages: AgentMessage[],
  registryArtifact?: (
    name: string,
    output: unknown,
  ) => AgentArtifact | undefined,
  activityLabel?: (name: string, status: AgentToolStatus) => string,
): AgentDisplayMessage[] {
  const display: AgentDisplayMessage[] = [];
  let activities: AgentToolActivity[] = [];
  let artifacts: AgentArtifact[] = [];

  for (const message of messages) {
    if (message.role === 'tool' && message.toolName) {
      const output = parseToolOutput(message.content);
      const error =
        isRecord(output) && typeof output.error === 'string'
          ? output.error
          : undefined;
      const status = error ? 'failed' : 'completed';
      activities.push({
        callId: message.id,
        toolName: message.toolName,
        label: activityLabel?.(message.toolName, status),
        status,
        error,
      });
      const artifact = error
        ? undefined
        : (registryArtifact?.(message.toolName, output) ??
          artifactFromToolOutput(message.toolName, output));
      if (artifact) artifacts.push(artifact);
      continue;
    }

    if (message.role === 'assistant') {
      display.push(toDisplayMessage(message, activities, artifacts));
      activities = [];
      artifacts = [];
    } else if (message.role === 'user') {
      display.push(toDisplayMessage(message));
    }
  }

  const last = display.at(-1);
  if (last?.role === 'user') last.interrupted = true;
  return display;
}

function artifactFromToolOutput(
  toolName: string,
  data: unknown,
): AgentArtifact | undefined {
  switch (toolName) {
    case 'getStockResearch':
      return { type: 'research', data: data as never };
    case 'getPortfolio':
      return { type: 'portfolio', data: data as never };
    case 'getTradingCalendar':
      return { type: 'trading_calendar', data: data as never };
    case 'getTradingCalendarDay':
      return { type: 'trading_calendar_day', data: data as never };
    case 'getStock':
      return { type: 'stock', data: data as never };
    case 'analyzeStock':
      return { type: 'analysis', data: data as never };
    case 'findOpportunities':
      return { type: 'opportunities', data: data as never };
    case 'getSwapQuote':
      return { type: 'quote', data: data as never };
    case 'proposeLimitOrder':
      return { type: 'limit_order', data: data as never };
    case 'getLimitOrders':
      return { type: 'limit_orders', data: data as never };
    case 'createBasket':
      return { type: 'basket', data: data as never };
    case 'prepareSwap':
      return { type: 'prepared_swap', data: data as never };
    case 'prepareBasketPurchase':
      return { type: 'prepared_basket', data: data as never };
    case 'prepareLock':
      return { type: 'prepared_lock', data: data as never };
    case 'prepareUnlock':
      return { type: 'prepared_unlock', data: data as never };
    case 'getVaults':
      return { type: 'vaults', data: data as never };
    default:
      return undefined;
  }
}

function parseToolOutput(content: string): unknown {
  try {
    return JSON.parse(content);
  } catch {
    // Some tools return plain text; pass it through as is.
    return content;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

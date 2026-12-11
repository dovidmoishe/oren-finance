import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  AgentArtifact,
  AgentChatRequest,
  AgentChatResponse,
  AgentDisplayMessage,
  AgentMessage,
  AgentStreamEvent,
  AgentTag,
  AgentThreadMessagesResponse,
  AgentToolActivity,
  AgentToolStatus,
} from '../../types/agent';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { AgentUnavailableError } from '../common/errors/provider.errors';
import { toolFailurePayload } from '../execution/simulation-reason';
import { ModelError } from '../agent-loop/errors';
import { PostgresRunSink } from '../agent-loop/recorder';
import type {
  AgentMessage as LoopMessage,
  ModelResponse,
  StopReason,
  ToolCall,
  ToolRecord,
  ToolSpec,
} from '../agent-loop/types';
import { isSameReply, previousAssistantContent } from './agent-followup';
import { buildInstructions, portfolioToContext } from './agent-context';
import { loadTaggedAgent } from './tagged-agent';
import {
  linkCompanyCitations,
  priorDripToolNote,
  stripEmptyDetailsFences,
  stripUnsolicitedTradeOffer,
} from './agent-reply';
import { AgentRepository } from './agent.repository';
import { outputTokensWithin } from './models/catalog';
import { ChatRun } from './models/chat-run';
import {
  AgentModelService,
  type ChatModelSource,
} from './models/agent-models.service';
import { streamTurn } from './models/stream-turn';
import { PortfolioService } from '../portfolio/portfolio.service';
import {
  AgentToolRegistry,
  type AgentToolContext,
  type AgentToolResult,
} from './tools/agent-tool.registry';
import type { ToolDefinition } from './tools/agent-tool';
import { GrowthRecorder } from '../admin/reporting/growth-recorder.service';

const MAX_TOOL_ROUNDS = 5;
const HISTORY_LIMIT = 100;

/**
 * The tools the terminal may use: reads and quotes. Anything that builds a wallet transaction
 * stays in the web app, and writer opinions stay off MCP clients, as on the MCP server itself.
 * A tool added to the registry is off here until it's listed.
 */
export const TERMINAL_TOOLS = new Set([
  'getPortfolio',
  'getPortfolioActivity',
  'getTradingCalendar',
  'getTradingCalendarDay',
  'isMarketOpen',
  'getMarketCalendar',
  'getMarketDayRecap',
  'getStock',
  'getStockChart',
  'getStockNews',
  'analyzeStock',
  'searchStocks',
  'findOpportunities',
  'getSignals',
  'getSwapQuote',
  'getLimitOrders',
  'getVaults',
  'getLeaderboard',
  'getTraderProfile',
  'getCompanyBrief',
  'getStockResearch',
]);

/** A caller already verified by an Oren MCP sign-in, such as the terminal. */
/** A caller whose session and wallet were already verified upstream. */
export interface VerifiedAgentCaller {
  userId: string;
  email?: string;
  surface: 'terminal' | 'app';
}

@Injectable()
export class AgentService {
  private readonly logger = new Logger(AgentService.name);

  constructor(
    private readonly repository: AgentRepository,
    private readonly tools: AgentToolRegistry,
    private readonly portfolioService: PortfolioService,
    @Inject(AgentModelService) private readonly models: ChatModelSource,
    @Optional() private readonly auth?: PrivyWalletAuth,
    @Optional() private readonly growth?: GrowthRecorder,
    @Optional() private readonly runs?: PostgresRunSink,
  ) {}

  async message(
    body: AgentChatRequest,
    access?: string | VerifiedAgentCaller,
  ): Promise<AgentChatResponse> {
    const events: AgentStreamEvent[] = [];
    let completed: Extract<
      AgentStreamEvent,
      { type: 'turn_completed' }
    > | null = null;
    let failed: Extract<AgentStreamEvent, { type: 'turn_failed' }> | null =
      null;

    for await (const event of this.streamMessage(body, undefined, access)) {
      if (event.type !== 'assistant_delta') events.push(event);
      if (event.type === 'turn_completed') completed = event;
      if (event.type === 'turn_failed') failed = event;
    }

    if (!completed) {
      throw new AgentUnavailableError(
        failed?.error.message ?? 'Oren could not complete the response',
      );
    }

    return {
      threadId: completed.threadId,
      message: completed.message,
      artifacts: completed.artifacts,
      events,
    };
  }

  async *streamMessage(
    body: AgentChatRequest,
    signal?: AbortSignal,
    access?: string | VerifiedAgentCaller,
  ): AsyncGenerator<AgentStreamEvent> {
    const verified = typeof access === 'object' ? access : undefined;
    const authorization = typeof access === 'string' ? access : undefined;
    const surface = verified?.surface ?? 'app';
    const turnId = randomUUID();
    let sequence = 0;
    const timestamp = () => new Date();
    let run: ChatRun | undefined;

    try {
      const walletAddress = assertNonEmpty(body.walletAddress, 'walletAddress');
      const content = assertNonEmpty(body.message, 'message');
      const entry = await this.models.resolve(verified?.userId, body.model);
      const caller: AgentToolContext = verified
        ? {
            walletAddress,
            userId: verified.userId,
            ...(verified.email ? { email: verified.email } : {}),
          }
        : await this.callerFor(walletAddress, authorization);
      // Checked before the message is saved, so a bad tag leaves no trace in the thread.
      const tagged = body.agentId
        ? await loadTaggedAgent(this.tools, caller, body.agentId)
        : undefined;
      const thread = body.threadId
        ? await this.loadThread(body.threadId, walletAddress)
        : await this.repository.createThread(walletAddress);
      const existingHistory = body.threadId
        ? await this.repository.listMessages(thread.id, HISTORY_LIMIT)
        : [];
      const unansweredUser = findUnansweredUser(existingHistory, content);
      const userMessage =
        unansweredUser ??
        (await this.repository.insertMessage({
          threadId: thread.id,
          role: 'user',
          content,
          agent: tagged?.tag,
        }));

      yield {
        type: 'turn_started',
        turnId,
        sequence: sequence++,
        timestamp: timestamp(),
        threadId: thread.id,
        message: toDisplayMessage(userMessage),
      };

      const chatModel = this.models.chatModel(entry);
      if (!chatModel) {
        throw new AgentUnavailableError('OPENAI_API_KEY is required for Agent');
      }

      const history = unansweredUser
        ? existingHistory
        : await this.repository.listMessages(thread.id, HISTORY_LIMIT);
      let messages: LoopMessage[] = historyToMessages(history);
      const artifacts: AgentArtifact[] = [];
      const activities: AgentToolActivity[] = [];
      const companySources: NonNullable<AgentToolResult['companySources']> = [];
      let assistantContent = '';
      const portfolioContext = await this.loadPortfolioContext(walletAddress);
      if (signal) caller.signal = signal;
      caller.threadId = thread.id;
      caller.chatModel = entry.id;
      const toolSpecs = this.tools
        .getSchemas(caller)
        .filter(
          (schema) =>
            surface !== 'terminal' || this.terminalAllows(schema.name),
        )
        .map(toToolSpec);
      let instructions = buildInstructions(
        walletAddress,
        body.context,
        portfolioContext,
        {
          includeDrip:
            surface !== 'terminal' && this.tools.dripEnabledFor(caller),
          surface,
        },
      );
      const priorDrip = priorDripToolNote(history);
      if (priorDrip) instructions += `\n\n${priorDrip}`;
      if (tagged) instructions += `\n\n${tagged.instructions}`;
      let system = instructions;
      let echoRetries = 0;
      let toolsRan = false;
      run = new ChatRun(this.runs, this.logger, turnId, chatModel.id, {
        catalogId: entry.id,
        ownerId: caller.userId,
        threadId: thread.id,
        surface,
      });
      await run.start();
      const maxUsd = this.models.maxMessageUsd;
      let limitMessage =
        'I hit my tool limit before I could complete that. Try narrowing the request.';
      let stopReason: StopReason = 'max_turns';

      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        throwIfAborted(signal);
        const spent = run.costUsd ?? 0;
        if (spent >= maxUsd) {
          limitMessage =
            'I reached the spending cap for one message before I could complete that. Try narrowing the request.';
          stopReason = 'budget';
          break;
        }

        let roundStreamedText = '';
        const contentBeforeRound = assistantContent;
        const turn = streamTurn(chatModel, {
          system,
          messages,
          tools: toolSpecs,
          toolChoice: 'auto',
          maxCostUsd: maxUsd - spent,
          // A hard output bound from the budget left, for gateways that do
          // not enforce maxCostUsd themselves.
          maxOutputTokens: outputTokensWithin(maxUsd - spent, entry.prices),
          traceId: turnId,
          ...(caller.userId ? { endUserId: caller.userId } : {}),
          signal,
        });
        let response: ModelResponse;
        for (;;) {
          const next = await turn.next();
          if (next.done) {
            response = next.value;
            break;
          }
          throwIfAborted(signal);
          if (next.value.type === 'text') {
            roundStreamedText += next.value.delta;
            assistantContent += next.value.delta;
            yield {
              type: 'assistant_delta',
              turnId,
              sequence: sequence++,
              timestamp: timestamp(),
              delta: next.value.delta,
            };
          } else if (roundStreamedText) {
            // The adapter is retrying the turn: what streamed so far is void.
            roundStreamedText = '';
            assistantContent = contentBeforeRound;
            yield {
              type: 'assistant_reset',
              turnId,
              sequence: sequence++,
              timestamp: timestamp(),
            };
          }
        }

        const functionCalls = response.message.toolCalls ?? [];
        if (functionCalls.length > 0) {
          if (roundStreamedText) {
            assistantContent = contentBeforeRound;
            yield {
              type: 'assistant_reset',
              turnId,
              sequence: sequence++,
              timestamp: timestamp(),
            };
          }
          messages = [...messages, response.message];
          toolsRan = true;
        } else {
          await run.turn(response, []);
          const previous = previousAssistantContent(history);
          if (
            echoRetries < 1 &&
            previous &&
            isSameReply(assistantContent, previous)
          ) {
            echoRetries += 1;
            const streamedEcho = assistantContent !== contentBeforeRound;
            assistantContent = contentBeforeRound;
            if (streamedEcho) {
              yield {
                type: 'assistant_reset',
                turnId,
                sequence: sequence++,
                timestamp: timestamp(),
              };
            }
            // A system note rather than the echoed reply plus a nudge: a
            // transcript ending on an assistant turn reads as a prefill to
            // some providers.
            system = `${instructions}\n\n${
              toolsRan
                ? 'Your last draft repeated your previous message verbatim. Write a new answer from the tool results already in this turn. Do not repeat that message.'
                : 'Your last draft repeated your previous message verbatim. Call a read-only tool if the question still needs data, then write a new answer. Do not repeat that message.'
            }`;
            continue;
          }

          if (!assistantContent.trim()) {
            assistantContent = 'I could not produce a response.';
            yield {
              type: 'assistant_delta',
              turnId,
              sequence: sequence++,
              timestamp: timestamp(),
              delta: assistantContent,
            };
          }
          const withoutOffer = stripUnsolicitedTradeOffer(
            assistantContent,
            activities,
          );
          const withCitations = linkCompanyCitations(
            withoutOffer,
            companySources,
          );
          if (withCitations !== assistantContent) {
            assistantContent = withCitations;
            yield {
              type: 'assistant_reset',
              turnId,
              sequence: sequence++,
              timestamp: timestamp(),
            };
            yield {
              type: 'assistant_delta',
              turnId,
              sequence: sequence++,
              timestamp: timestamp(),
              delta: withCitations,
            };
          }
          const finalText =
            stripEmptyDetailsFences(assistantContent) ||
            'I could not produce a response.';
          const assistant = await this.saveAssistantMessage(
            thread.id,
            finalText,
            entry.id,
            tagged?.tag,
          );
          await run.finish('end_turn', finalText, null);
          yield {
            type: 'turn_completed',
            turnId,
            sequence: sequence++,
            timestamp: timestamp(),
            threadId: thread.id,
            message: toDisplayMessage(assistant, activities, artifacts),
            artifacts: artifacts.length > 0 ? artifacts : undefined,
          };
          return;
        }

        const toolRecords: ToolRecord[] = [];
        for (const call of functionCalls) {
          throwIfAborted(signal);
          const toolName = call.name;
          const callId = call.id;
          const toolStarted = Date.now();
          const running = this.tools.activityLabel(toolName, 'running');
          activities.push({
            callId,
            toolName,
            label: running,
            status: 'running',
          });
          yield {
            type: 'tool_started',
            turnId,
            sequence: sequence++,
            timestamp: timestamp(),
            callId,
            toolName,
            label: running,
          };

          let args: unknown = {};
          try {
            if (surface === 'terminal' && !this.terminalAllows(toolName))
              throw new BadRequestException(
                `${toolName} is only available in the Oren app`,
              );
            args = parseArguments(call.arguments);
            const result = await this.tools.dispatch(toolName, args, caller);
            if (toolName === 'getStockResearch' && caller.userId) {
              void this.growth?.recordResearch({
                accountId: caller.userId,
                sourceId: `in_app:${caller.userId}:${callId}`,
                lane: 'in_app',
                tool: 'getStockResearch',
              });
            }
            await this.repository.insertMessage({
              threadId: thread.id,
              role: 'tool',
              content: JSON.stringify(result.output),
              toolName,
              toolPayload: args,
            });
            if (result.artifact) artifacts.push(result.artifact);
            if (result.companySources)
              companySources.push(...result.companySources);
            const done = this.tools.activityLabel(toolName, 'completed');
            const activity = activities.find((item) => item.callId === callId);
            if (activity) {
              activity.status = 'completed';
              activity.label = done;
            }
            yield {
              type: 'tool_completed',
              turnId,
              sequence: sequence++,
              timestamp: timestamp(),
              callId,
              toolName,
              label: done,
              artifact: result.artifact,
            };
            const output = JSON.stringify(result.modelOutput ?? result.output);
            messages.push(toolMessage(call, output));
            toolRecords.push(
              toolRecord(call, args, toolStarted, output, false),
            );
          } catch (error) {
            const payload = toolFailurePayload(error);
            await this.repository.insertMessage({
              threadId: thread.id,
              role: 'tool',
              content: JSON.stringify(payload),
              toolName,
              toolPayload: { failed: true },
            });
            const activity = activities.find((item) => item.callId === callId);
            if (activity) {
              activity.status = 'failed';
              activity.error = payload.error;
            }
            yield {
              type: 'tool_failed',
              turnId,
              sequence: sequence++,
              timestamp: timestamp(),
              callId,
              toolName,
              label: running,
              error: payload.error,
            };
            const output = JSON.stringify(payload);
            messages.push(toolMessage(call, output));
            toolRecords.push(toolRecord(call, args, toolStarted, output, true));
          }
        }
        await run.turn(response, toolRecords);
      }

      const separator = assistantContent.trim() ? '\n\n' : '';
      assistantContent += `${separator}${limitMessage}`;
      yield {
        type: 'assistant_delta',
        turnId,
        sequence: sequence++,
        timestamp: timestamp(),
        delta: `${separator}${limitMessage}`,
      };
      const finalText = stripEmptyDetailsFences(assistantContent);
      const assistant = await this.saveAssistantMessage(
        thread.id,
        finalText,
        entry.id,
        tagged?.tag,
      );
      await run.finish(stopReason, finalText, limitMessage);
      yield {
        type: 'turn_completed',
        turnId,
        sequence: sequence++,
        timestamp: timestamp(),
        threadId: thread.id,
        message: toDisplayMessage(assistant, activities, artifacts),
        artifacts: artifacts.length > 0 ? artifacts : undefined,
      };
    } catch (error) {
      const aborted = isAbortError(error) || Boolean(signal?.aborted);
      const message = chatErrorMessage(error);
      if (error instanceof ModelError)
        this.logger.warn(`chat model error (${error.kind}): ${error.message}`);
      await run?.finish(
        aborted ? 'aborted' : 'model_error',
        '',
        aborted ? null : message,
      );
      if (aborted) return;
      yield {
        type: 'turn_failed',
        turnId,
        sequence: sequence++,
        timestamp: timestamp(),
        error: {
          code:
            error instanceof BadRequestException
              ? 'bad_request'
              : 'agent_error',
          message,
          retryable: !(error instanceof BadRequestException),
        },
      };
    }
  }

  async getThreadMessages(
    threadId: string,
    walletAddress: string,
  ): Promise<AgentThreadMessagesResponse> {
    const wallet = assertNonEmpty(walletAddress, 'walletAddress');
    const thread = await this.loadThread(threadId, wallet);
    const messages = await this.repository.listMessages(
      thread.id,
      HISTORY_LIMIT,
    );
    return {
      thread,
      messages: toDisplayHistory(
        messages,
        (name, output) => this.tools.artifactFromOutput(name, output),
        (name, status) => this.tools.activityLabel(name, status),
      ),
    };
  }

  private async loadThread(id: string, walletAddress: string) {
    const thread = await this.repository.getThread(id);
    if (!thread) throw new BadRequestException('threadId not found');
    if (thread.walletAddress !== walletAddress) {
      throw new BadRequestException(
        'threadId does not belong to walletAddress',
      );
    }
    return thread;
  }

  private saveAssistantMessage(
    threadId: string,
    content: string,
    model: string,
    agent?: AgentTag,
  ): Promise<AgentMessage> {
    return this.repository.insertMessage({
      threadId,
      role: 'assistant',
      content,
      model,
      agent,
    });
  }

  /** Terminal tools: the fixed allowlist plus registry tools marked terminal-safe. */
  private terminalAllows(name: string): boolean {
    return TERMINAL_TOOLS.has(name) || this.tools.terminalSafe(name);
  }

  private async callerFor(
    walletAddress: string,
    authorization?: string,
  ): Promise<AgentToolContext> {
    const caller: AgentToolContext = { walletAddress };
    if (authorization && this.auth) {
      const identity = await this.auth.requireResearchIdentity(
        authorization,
        walletAddress,
      );
      caller.userId = identity.userId;
      if (identity.email) caller.email = identity.email;
    }
    return caller;
  }

  private async loadPortfolioContext(walletAddress: string) {
    try {
      return portfolioToContext(
        await this.portfolioService.getPortfolio(walletAddress),
      );
    } catch (error) {
      this.logger.warn(
        `Portfolio context unavailable for ${walletAddress}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return undefined;
    }
  }
}

function findUnansweredUser(
  messages: AgentMessage[],
  content: string,
): AgentMessage | undefined {
  const lastAssistantIndex = messages.findLastIndex(
    (message) => message.role === 'assistant',
  );
  return messages
    .slice(lastAssistantIndex + 1)
    .findLast(
      (message) => message.role === 'user' && message.content === content,
    );
}

/** Stored thread history as chat messages: user and assistant text, as before. */
function historyToMessages(messages: AgentMessage[]): LoopMessage[] {
  return messages.flatMap((message): LoopMessage[] =>
    message.role === 'user' || message.role === 'assistant'
      ? [{ role: message.role, content: message.content }]
      : [],
  );
}

function toToolSpec(definition: ToolDefinition): ToolSpec {
  return {
    name: definition.name,
    description: definition.description,
    parameters: definition.parameters,
    ...(definition.strict !== undefined ? { strict: definition.strict } : {}),
  };
}

function parseArguments(args: unknown): unknown {
  if (typeof args !== 'string' || !args.trim()) return {};
  return JSON.parse(args);
}

function toolMessage(call: ToolCall, content: string): LoopMessage {
  return { role: 'tool', toolCallId: call.id, name: call.name, content };
}

function toolRecord(
  call: ToolCall,
  input: unknown,
  started: number,
  output: string,
  isError: boolean,
): ToolRecord {
  return {
    id: call.id,
    name: call.name,
    input,
    ms: Date.now() - started,
    isError,
    denied: false,
    resultChars: output.length,
  };
}

/** Gateway details go to the log; the user sees a plain reason. */
function chatErrorMessage(error: unknown): string {
  if (error instanceof ModelError)
    return error.kind === 'budget_exceeded'
      ? 'This message reached its spending cap. Try narrowing the request.'
      : 'The model could not complete the response';
  return error instanceof Error ? error.message : String(error);
}

function toDisplayMessage(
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

function toDisplayHistory(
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

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || error.name === 'AbortedError')
  );
}

function assertNonEmpty(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new BadRequestException(`${field} is required`);
  }
  return value.trim();
}
